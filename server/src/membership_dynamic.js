/**
 * ============================================================================
 * DYNAMIC MEMBERSHIP SYSTEM (Seed File Based) WITH SAFE FILE LOCKING
 * ============================================================================
 *
 * Locking strategy:
 *   - Atomic mkdir() for lock acquisition
 *   - Timestamp-based stale-lock recovery
 *
 * Safe for:
 *   - Node.js main thread
 *   - Docker shared volumes
 *   - Multiple concurrent workers
 *
 * ============================================================================
 */

import fs from "fs";
import os from "os";
import path from "path";

/* ============================================================
   CONFIG
   ============================================================ */

const SEED_FILE = process.env.SEED_FILE || "/shared/nodes.json";
const LOCK_DIR = "/shared/nodes.lock";
const LOCK_TS_FILE = `${LOCK_DIR}/ts`;

const HEARTBEAT_INTERVAL = 1000; // 1s
const HEARTBEAT_TTL = 5000;      // 5s
const LOCK_STALE_MS = 5000;      // 5s

/* ============================================================
   UTILITIES
   ============================================================ */

/** Busy sleep (safe replacement for Atomics.wait) */
function sleep(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { }
}

/** Ensure seed directory & file exist */
function ensureFile() {
  const dir = path.dirname(SEED_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(SEED_FILE)) fs.writeFileSync(SEED_FILE, "[]");
}

/* ============================================================
   FILE LOCKING (ATOMIC + STALE RECOVERY)
   ============================================================ */

/** Acquire directory lock (blocks until available) */
function acquireLock() {
  while (true) {
    try {
      fs.mkdirSync(LOCK_DIR);
      fs.writeFileSync(LOCK_TS_FILE, Date.now().toString());
      return;
    } catch {
      // Lock exists — check if stale
      try {
        if (fs.existsSync(LOCK_TS_FILE)) {
          const ts = Number(fs.readFileSync(LOCK_TS_FILE, "utf8"));
          if (Date.now() - ts > LOCK_STALE_MS) {
            console.warn("membership: stale lock detected, breaking it");
            fs.rmSync(LOCK_DIR, { recursive: true, force: true });
            continue;
          }
        }
      } catch {
        // ignore and retry
      }
      sleep(10);
    }
  }
}

/** Release directory lock */
function releaseLock() {
  try {
    fs.rmSync(LOCK_DIR, { recursive: true, force: true });
  } catch (err) {
    console.error("membership: failed to release lock:", err);
  }
}

/* ============================================================
   SAFE FILE OPERATIONS
   ============================================================ */

function readMembersSafe() {
  ensureFile();
  acquireLock();
  try {
    const raw = fs.readFileSync(SEED_FILE, "utf8");
    return JSON.parse(raw || "[]");
  } catch (err) {
    console.error("membership: read error:", err);
    return [];
  } finally {
    releaseLock();
  }
}

function writeMembersSafe(arr) {
  ensureFile();
  acquireLock();
  try {
    fs.writeFileSync(SEED_FILE, JSON.stringify(arr, null, 2));
  } catch (err) {
    console.error("membership: write error:", err);
  } finally {
    releaseLock();
  }
}

/* ============================================================
   PUBLIC API
   ============================================================ */

/**
 * Register this worker in the membership file
 */
export function registerSelf(hostname, zmqAddr, dbUrl) {
  const now = Date.now();

  const entry = {
    id: hostname,
    zmq: zmqAddr,
    dbUrl,
    last_heartbeat: now
  };

  let members = readMembersSafe();
  members = members.filter(m => m.id !== hostname);
  members.push(entry);

  writeMembersSafe(members);

  console.log("membership: registered worker", hostname);
  return entry;
}

/**
 * Periodic heartbeat updater
 */
export function startHeartbeat(dbUrl) {
  const hostname = os.hostname();
  const zmqAddr = `tcp://${hostname}:${process.env.RPC_PORT || 6000}`;

  setInterval(() => {
    let members = readMembersSafe();
    const now = Date.now();
    let updated = false;

    members = members.map(m => {
      if (m.id === hostname) {
        updated = true;
        return {
          ...m,
          last_heartbeat: now,
          zmq: zmqAddr,
          dbUrl
        };
      }
      return m;
    });

    if (!updated) {
      members.push({
        id: hostname,
        zmq: zmqAddr,
        dbUrl,
        last_heartbeat: now
      });
    }

    writeMembersSafe(members);
  }, HEARTBEAT_INTERVAL);

  console.log("membership: heartbeat started for", hostname);
}

/**
 * Return only alive nodes and prune dead ones
 */
export function getMembers() {
  const now = Date.now();
  const members = readMembersSafe();

  const alive = members.filter(
    m => now - (m.last_heartbeat || 0) <= HEARTBEAT_TTL
  );

  if (alive.length !== members.length) {
    writeMembersSafe(alive);
    console.log("membership: pruned dead workers");
  }

  return alive;
}

/**
 * Explicitly remove a node (used on repeated RPC failures)
 */
export function markNodeAsDead(zmqAddress) {
  let members = readMembersSafe();
  members = members.filter(m => m.zmq !== zmqAddress);
  writeMembersSafe(members);

  console.log("membership: removed dead node", zmqAddress);
}
