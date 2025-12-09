/**
 * ------------------------------------------------------------
 * DYNAMO REPLICATION PARAMETERS
 * ------------------------------------------------------------
 * WORKER_COUNT: number of worker nodes in the cluster.
 * N — Replication factor: how many replicas for each key.
 * R — Read quorum: how many nodes must reply for a successful read.
 * W — Write quorum: how many nodes must acknowledge a write.
 *
 * With WORKER_COUNT = 3:
 *   N = 3  → we replicate to all 3 workers.
 *   W = 2  → 2 workers must confirm a write.
 *   R = 2  → 2 workers must return a row for a read.
 *
 */

import os from "os";
import Ring from "./ring.js";
import { getMembers } from "./membership_dynamic.js";
import { sendRpc } from "./zmq_comm.js";
import { enqueueHint } from "./hinted_handoff.js";
import dotenv from "dotenv";
dotenv.config();

/* ================================================================
   DYNAMIC DYNAMO PARAMETERS (N, W, R)
   ================================================================ */

/**
 * computeParams()
 * Reads the membership file and returns N/W/R computed from the
 * number of unique active members.
 */
function computeParams() {
  const rawMembers = getMembers() || [];

  // Make sure we only count unique node ids (defensive against duplicates)
  const unique = new Map();
  for (const m of rawMembers) {
    if (!m || !m.id) continue;
    if (!unique.has(m.id)) unique.set(m.id, m);
  }
  const members = Array.from(unique.values());
  const count = members.length;

  const N = Math.max(1, count);                 // replicate to all known nodes
  const W = Math.max(1, Math.ceil(N / 2));     // majority write
  const R = Math.max(1, Math.ceil(N / 2));     // majority read

  return { N, W, R, count, members };
}

/**
 * getDynamoParams()
 * Public function that returns the dynamic params and logs them.
 */
export function getDynamoParams() {
  const p = computeParams();
  console.log("Dynamo params (dynamic):", { N: p.N, W: p.W, R: p.R, count: p.count });
  return p;
}

/* ================================================================
   CONSISTENT HASHING RING
   ================================================================ */

const vnodeCount = Number(process.env.VNODE_COUNT || 128);

/**
 * buildRing(members?)
 * Rebuild the ring from provided members or from membership file.
 * Returns the constructed ring instance.
 */
function buildRing(membersOverride = null) {
  const ring = new Ring(vnodeCount);

  const p = membersOverride ? { members: membersOverride } : computeParams();
  const members = p.members || [];

  for (const m of members) {
    if (!m || !m.id || !m.zmq) continue;
    // store zmq + dbUrl in meta
    ring.addNode(m.id, { zmq: m.zmq, dbUrl: m.dbUrl || process.env.DATABASE_URL });
  }

  return ring;
}

/* ================================================================
   UTIL: make safe RPC to a target; return { ok, resp, error }
   Does NOT mutate membership file (no automatic removal here).
   ================================================================ */
async function trySendRpc(target, msg, timeoutMs = 5000) {
  try {
    const resp = await sendRpc(target.zmq, msg, timeoutMs);
    return { ok: true, resp };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

/* ================================================================
   PUT (WRITE)
   ================================================================ */

export async function putRow(table, pkName, pkValue, cols) {
  const ts = Date.now();
  const meta = { ts, writer: process.env.NODE_ID || os.hostname() };
  const msg = { type: "PUT_ROW", table, pkName, pkValue, cols, meta };

  // rebuild ring from current members
  const p = computeParams();
  const ring = buildRing(p.members);

  // Use requested replication factor = number of known members (N)
  const targets = ring.getNodesForKey(`${table}:${pkValue}`, p.N);

  if (!targets || targets.length === 0) {
    return { ok: false, error: "no targets available" };
  }

  // effective parameters from actual targets
  const effectiveN = targets.length;
  const effectiveW = Math.max(1, Math.ceil(effectiveN / 2));

  // send write to all targets in parallel
  const promises = targets.map(async (t) => {
    const r = await trySendRpc(t, msg);
    if (r.ok && r.resp && (r.resp.ok === true) && r.resp.applied !== false) {
      return { ok: true, target: t };
    } else {
      // If resp exists but applied:false (e.g., stale or exists), we treat as not success for quorum
      return { ok: false, target: t, error: r.error || (r.resp && r.resp.error) };
    }
  });

  const results = await Promise.all(promises);
  const successCount = results.filter(r => r.ok).length;

  // enqueue hinted handoff for failures
  for (const r of results.filter(r => !r.ok)) {
    // persist original msg so it can be replayed later
    const payload = { ...msg, _targetZmq: r.target.zmq };
    enqueueHint(r.target.id, r.target.zmq, payload).catch((e) => {
      // non-fatal
      console.error("enqueueHint error:", e?.message || e);
    });
  }

  if (successCount >= effectiveW) {
    return { ok: true, successes: successCount, required: effectiveW };
  }

  return {
    ok: false,
    error: "write quorum not achieved",
    successes: successCount,
    required: effectiveW
  };
}

/* ================================================================
   GET (READ)
   ================================================================ */

export async function getRow(table, pkName, pkValue) {
  // rebuild ring from current members
  const p = computeParams();
  const ring = buildRing(p.members);

  const targets = ring.getNodesForKey(`${table}:${pkValue}`, p.N);
  if (!targets || targets.length === 0) return null;

  const effectiveN = targets.length;
  const effectiveR = Math.max(1, Math.ceil(effectiveN / 2));

  // query all targets in parallel
  const promises = targets.map(async (t) => {
    try {
      const resp = await sendRpc(t.zmq, { type: "GET_ROW", table, pkName, pkValue });
      if (resp && resp.ok && resp.found) return { ok: true, target: t, row: resp.row };
      if (resp && resp.ok && !resp.found) return { ok: true, target: t, row: null };
      return { ok: false, target: t, error: resp && resp.error };
    } catch (err) {
      return { ok: false, target: t, error: String(err) };
    }
  });

  const results = await Promise.all(promises);
  const successes = results.filter(r => r.ok);

  // Not enough replicas responding to satisfy read quorum
  if (successes.length < effectiveR) return null;

  // pick newest row by updated_at
  let best = null;
  for (const s of successes) {
    if (!s.row) continue;
    const ts = Number(s.row.updated_at || 0);
    if (!best || ts > Number(best.row.updated_at || 0)) best = s;
  }

  if (!best) return null;

  // READ-REPAIR: send best copy to outdated replicas
  for (const s of successes) {
    const replicaTs = Number(s.row?.updated_at || 0);
    const bestTs = Number(best.row.updated_at || 0);

    if (!s.row || replicaTs < bestTs) {
      const payload = {
        type: "PUT_ROW",
        table,
        pkName,
        pkValue,
        cols: { ...best.row, updated_at: bestTs },
        meta: { ts: bestTs, writer: process.env.NODE_ID || os.hostname() },
        _targetZmq: s.target.zmq
      };

      // fire-and-forget; on failure save hint
      sendRpc(s.target.zmq, payload).catch(() =>
        enqueueHint(s.target.id, s.target.zmq, payload)
      );
    }
  }

  return best.row;
}

/* ================================================================
   QUERY (SCAN)
   ================================================================ */

export async function queryTable(table, where = {}) {
  const p = computeParams();
  const ring = buildRing(p.members);

  const targets = ring.getNodesForKey(table, p.N);
  if (!targets || targets.length === 0) return [];

  const promises = targets.map(async (t) => {
    try {
      const resp = await sendRpc(t.zmq, { type: "QUERY", table, where });
      if (resp && resp.ok) return resp.rows || [];
      return [];
    } catch (err) {
      return [];
    }
  });

  const results = await Promise.all(promises);
  const merged = results.flat();

  // dedupe by id, prefer newest updated_at
  const map = new Map();
  for (const row of merged) {
    if (!row || !row.id) continue;
    const cur = map.get(row.id);
    const ts = Number(row.updated_at || 0);
    if (!cur || ts > Number(cur.updated_at || 0)) map.set(row.id, row);
  }

  return Array.from(map.values());
}

/* ================================================================
   DELETE (WRITE)
   ================================================================ */

export async function deleteRow(table, pkName, pkValue) {
  const ts = Date.now();
  const meta = { ts, writer: process.env.NODE_ID || os.hostname() };
  const msg = { type: "DELETE_ROW", table, pkName, pkValue, meta };

  const p = computeParams();
  const ring = buildRing(p.members);

  const targets = ring.getNodesForKey(`${table}:${pkValue}`, p.N);
  if (!targets || targets.length === 0) {
    return { ok: false, error: "no targets available" };
  }

  const effectiveN = targets.length;
  const effectiveW = Math.max(1, Math.ceil(effectiveN / 2));

  const promises = targets.map(async (t) => {
    try {
      const resp = await sendRpc(t.zmq, msg);
      if (resp && resp.ok) return { ok: true, target: t };
      return { ok: false, target: t, error: resp && resp.error };
    } catch (err) {
      return { ok: false, target: t, error: String(err) };
    }
  });

  const results = await Promise.all(promises);
  const successCount = results.filter(r => r.ok).length;

  for (const r of results.filter(r => !r.ok)) {
    const payload = { ...msg, _targetZmq: r.target.zmq };
    enqueueHint(r.target.id, r.target.zmq, payload).catch((e) => {
      console.error("enqueueHint error:", e?.message || e);
    });
  }

  if (successCount >= effectiveW) {
    return { ok: true, successes: successCount, required: effectiveW };
  }

  return {
    ok: false,
    error: "delete quorum not achieved",
    successes: successCount,
    required: effectiveW
  };
}
