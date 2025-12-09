/**
 * ============================================================================
 * DYNAMIC MEMBERSHIP SYSTEM (Seed File Based)
 * ----------------------------------------------------------------------------
 * Dynamo-style systems require each node to know the set of all active nodes
 * so that:
 *   - the consistent hashing ring can be constructed,
 *   - writes can be replicated,
 *   - reads can be quorum-validated.
 *
 * In this simplified implementation, cluster membership is stored in a shared
 * JSON file (`nodes.json`), mounted inside all worker containers through a
 * Docker volume ("shared-data").
 *
 * Each worker registers itself at startup by appending an entry such as:
 *     { id: "hostname123", zmq: "tcp://hostname123:6000" }
 *
 * Every worker then reads this file to know which peers exist in the cluster.
 *
 * ============================================================================
 */

import fs from "fs";
import os from "os";
import path from "path";

const SEED_FILE = process.env.SEED_FILE || "/shared/nodes.json";
const HEARTBEAT_INTERVAL = 1000;  // 1 seconds
const HEARTBEAT_TTL = 5000;      // 5 seconds before removing a dead node

// Ensure the directory and file exist
function ensureFile() {
  const dir = path.dirname(SEED_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (!fs.existsSync(SEED_FILE)) {
    fs.writeFileSync(SEED_FILE, "[]");
  }
}

function readMembers() {
  ensureFile();
  try {
    const raw = fs.readFileSync(SEED_FILE, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    console.error("Error reading membership file:", err);
    return [];
  }
}

function writeMembers(arr) {
  ensureFile();
  try {
    fs.writeFileSync(SEED_FILE, JSON.stringify(arr, null, 2));
  } catch (err) {
    console.error("Error writing membership file:", err);
  }
}

/**
 * Register worker with:
 *   - id
 *   - zmq address
 *   - dbUrl (required for coordinator)
 *   - last_heartbeat timestamp
 */
export function registerSelf(hostname, zmqAddr, dbUrl) {
  ensureFile();
  const now = Date.now();

  const entry = {
    id: hostname,
    zmq: zmqAddr,
    dbUrl,
    last_heartbeat: now
  };

  let members = readMembers();

  // Remove old entry for same worker
  members = members.filter(m => m.id !== hostname);

  // Add the fresh entry
  members.push(entry);

  writeMembers(members);

  console.log("Registered worker:", entry);

  return entry;
}

/**
 * Heartbeat every 5 seconds, updating:
 *   - last_heartbeat
 *   - dbUrl (in case worker restarts)
 */
export function startHeartbeat(dbUrl) {
  const hostname = os.hostname();
  const zmqAddr = `tcp://${hostname}:${process.env.RPC_PORT || 6000}`;

  setInterval(() => {
    let members = readMembers();
    const now = Date.now();

    let updated = false;

    members = members.map(m => {
      if (m.id === hostname) {
        updated = true;
        return {
          ...m,
          last_heartbeat: now,
          dbUrl,        // keep DB URL up to date
          zmq: zmqAddr  // keep zmq updated too
        };
      }
      return m;
    });

    // If worker restarted and entry was missing
    if (!updated) {
      members.push({
        id: hostname,
        zmq: zmqAddr,
        dbUrl,
        last_heartbeat: now
      });
    }

    writeMembers(members);
  }, HEARTBEAT_INTERVAL);

  console.log("Heartbeat started for", hostname);
}

/**
 * Get only alive members (workers)
 */
export function getMembers() {
  let members = readMembers();
  const now = Date.now();

  // Keep only recently alive nodes
  const alive = members.filter(
    m => now - m.last_heartbeat <= HEARTBEAT_TTL
  );

  // Prune dead nodes from file
  if (alive.length !== members.length) {
    writeMembers(alive);
    console.log("Pruned dead workers from membership file");
  }

  return alive;
}


/**
 * Marks a node as dead and removes it from the nodes.json
 */
export function markNodeAsDead(zmqAddress) {
  const members = getMembers();

  const filtered = members.filter(m => m.zmq !== zmqAddress);

  fs.writeFileSync("/shared/nodes.json",
    JSON.stringify(filtered, null, 2)
  );

  console.log("Removed dead node:", zmqAddress);
}