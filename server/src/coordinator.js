import os from "os";
import Ring from "./ring.js";
import { getMembers } from "./membership_dynamic.js";
import { sendRpc } from "./zmq_comm.js";
import { enqueueHint } from "./hinted_handoff.js";
import dotenv from "dotenv";
dotenv.config();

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
 * With only 1 worker:
 *   N = 1, W = 1, R = 1
 */
const WORKER_COUNT = Number(process.env.WORKER_COUNT || 1);

export const N = WORKER_COUNT;
export const W = Math.ceil(WORKER_COUNT / 2);
export const R = Math.ceil(WORKER_COUNT / 2);

console.log("Dynamo params:", { WORKER_COUNT, N, R, W });

/**
 * ------------------------------------------------------------
 * VIRTUAL NODE COUNT (consistent hashing)
 * ------------------------------------------------------------
 * A higher number means smoother load distribution.
 * Dynamo normally uses 128 or 256 vnodes per physical node.
 */
const vnodeCount = Number(process.env.VNODE_COUNT || 128);

/**
 * ------------------------------------------------------------
 * CONSISTENT HASHING RING
 * ------------------------------------------------------------
 * The ring maps keys -> worker nodes consistently.
 * We rebuild it whenever cluster membership changes.
 */
let ring = new Ring(vnodeCount);

/**
 * buildRing()
 * Rebuilds the consistent hashing ring from live members.
 */
function buildRing() {
  ring = new Ring(vnodeCount);

  // getMembers reads from /shared/nodes.json
  const members = getMembers();

  // Each worker registers: { id, zmq: "tcp://...", dbUrl }
  for (const m of members) {
    ring.addNode(m.id, { zmq: m.zmq, dbUrl: m.dbUrl });
  }
}
buildRing();

/**
 * ============================================================
 * WRITE OPERATION — putRow(...)
 * ============================================================
 * This is Dynamo’s write path:
 * 1. Compute timestamp + writer metadata.
 * 2. Determine the N replica nodes via consistent hashing.
 * 3. sendRpc to each target node.
 * 4. Count how many succeed.
 * 5. If < W succeed, write fails and hinted-handoff queues are used.
 */
export async function putRow(table, pkName, pkValue, cols) {
  const ts = Date.now();

  // Metadata used for conflict resolution
  const meta = { ts, writer: process.env.NODE_ID || os.hostname() };

  const msg = { type: "PUT_ROW", table, pkName, pkValue, cols, meta };

  buildRing();
  const targets = ring.getNodesForKey(`${table}:${pkValue}`, N);

  // Send the write to all N replicas
  const promises = targets.map(async t => {
    try {
      const resp = await sendRpc(t.zmq, msg);

      if (resp && resp.ok)
        return { ok: true, target: t, resp };

      return { ok: false, target: t, error: resp && resp.error };
    } catch (err) {
      return { ok: false, target: t, error: String(err) };
    }
  });

  const results = await Promise.all(promises);
  const successCount = results.filter(r => r.ok).length;

  /**
   * For any failed replica → use hinted-handoff
   * to ensure consistency when the node comes back.
   */
  for (const r of results.filter(r => !r.ok)) {
    const payload = { ...msg, _targetZmq: r.target.zmq };
    enqueueHint(r.target.id, r.target.zmq, payload).catch(() => { });
  }

  // Enforce W quorum
  if (successCount >= W) return { ok: true };
  return {
    ok: false,
    error: "write quorum not achieved",
    successes: successCount
  };
}

/**
 * ============================================================
 * READ OPERATION — getRow(...)
 * ============================================================
 * Dynamo read semantics:
 * 1. Query all N replicas.
 * 2. Pick the version with highest updated_at timestamp.
 * 3. Perform read-repair on outdated replicas.
 * 4. Return the best version.
 */
export async function getRow(table, pkName, pkValue) {
  buildRing();

  const targets = ring.getNodesForKey(`${table}:${pkValue}`, N);

  const promises = targets.map(async t => {
    try {
      const resp = await sendRpc(t.zmq, {
        type: "GET_ROW",
        table, pkName, pkValue
      });

      // Found row → good
      if (resp && resp.ok && resp.found) return { ok: true, target: t, row: resp.row };

      // Not found → still a valid answer
      if (resp && resp.ok && !resp.found) return { ok: true, target: t, row: null };

      return { ok: false, target: t, error: resp && resp.error };

    } catch (err) {
      return { ok: false, target: t, error: String(err) };
    }
  });

  const results = await Promise.all(promises);
  const successes = results.filter(r => r.ok);

  // No replicas reachable → row is unavailable
  if (successes.length === 0) return null;

  /**
   * Find the newest version among all replicas
   */
  let best = null;

  for (const s of successes) {
    if (!s.row) continue;
    const ts = Number(s.row.updated_at || 0);

    if (!best || ts > Number(best.row.updated_at || 0))
      best = s;
  }

  if (!best) return null;

  /**
   * READ REPAIR:
   * For replicas with older versions, send an update
   * so they eventually converge.
   */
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

      sendRpc(s.target.zmq, payload)
        .catch(() => enqueueHint(s.target.id, s.target.zmq, payload));
    }
  }

  return best.row;
}

/**
 * ============================================================
 * QUERY TABLE (non-key-based scanning)
 * ============================================================
 * For /api/lists and other operations that query by fields
 * other than the primary key, we:
 * 1. Ask every replica node.
 * 2. Merge all rows.
 * 3. Deduplicate using newest timestamp.
 */
export async function queryTable(table, where = {}) {
  buildRing();

  const targets = ring.getNodesForKey(table, N);

  const promises = targets.map(async t => {
    try {
      const resp = await sendRpc(t.zmq, { type: "QUERY", table, where });

      if (resp && resp.ok)
        return { ok: true, target: t, rows: resp.rows || [] };

      return { ok: false, target: t, error: resp && resp.error };

    } catch (err) {
      return { ok: false, target: t, error: String(err) };
    }
  });

  const results = await Promise.all(promises);

  // Flatten all returned rows from replicas
  const successes = results.filter(r => r.ok).map(r => r.rows).flat();

  // Deduplicate by id using latest timestamp
  const map = new Map();

  for (const row of successes) {
    const id = row.id;
    const cur = map.get(id);
    const ts = Number(row.updated_at || 0);

    if (!cur || ts > Number(cur.updated_at || 0))
      map.set(id, row);
  }

  return Array.from(map.values());
}

/**
 * ============================================================
 * DELETE OPERATION — deleteRow(...)
 * ============================================================
 * Very similar to putRow:
 * 1. Send DELETE_ROW to all replicas.
 * 2. Count successes.
 * 3. Use hinted-handoff for failures.
 * 4. Enforce W quorum.
 */
export async function deleteRow(table, pkName, pkValue) {
  const ts = Date.now();
  const meta = { ts, writer: process.env.NODE_ID || os.hostname() };

  const msg = { type: "DELETE_ROW", table, pkName, pkValue, meta };

  buildRing();
  const targets = ring.getNodesForKey(`${table}:${pkValue}`, N);

  const promises = targets.map(async t => {
    try {
      const resp = await sendRpc(t.zmq, msg);

      if (resp && resp.ok)
        return { ok: true, target: t, resp };

      return { ok: false, target: t, error: resp && resp.error };

    } catch (err) {
      return { ok: false, target: t, error: String(err) };
    }
  });

  const results = await Promise.all(promises);
  const successCount = results.filter(r => r.ok).length;

  // Hinted handoff for failures
  for (const r of results.filter(r => !r.ok)) {
    enqueueHint(
      r.target.id,
      r.target.zmq,
      { ...msg, _targetZmq: r.target.zmq }
    ).catch(() => { });
  }

  // Enforce write quorum
  if (successCount >= W) return { ok: true };

  return {
    ok: false,
    error: "delete quorum not achieved",
    successes: successCount
  };
}
