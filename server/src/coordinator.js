/**
 * =============================================================================
 * COORDINATOR — Dynamo-style replication (NO local oplog)
 * =============================================================================
 *
 * Responsibilities:
 *  - Choose replica nodes using consistent hashing
 *  - Send APPLY_OP to storage nodes
 *  - Enforce write quorum (W)
 *  - Enforce read quorum (R)
 *  - Perform read-repair
 *
 * =============================================================================
 */

import dotenv from "dotenv";
import { sendRpc } from "./zmq_comm.js";
import Ring from "./ring.js";
import { getMembers } from "./membership_dynamic.js";
import { v4 as uuidv4 } from "uuid";

dotenv.config();

/* =============================================================================
   CONSISTENT HASHING RING
============================================================================= */

const vnodeCount = Number(process.env.VNODE_COUNT || 128);
let ring = new Ring(vnodeCount);

function buildRing() {
  ring = new Ring(vnodeCount);
  const members = getMembers();
  for (const m of members) {
    ring.addNode(m.id, { zmq: m.zmq });
  }
}

/* =============================================================================
   PUT (WRITE)
============================================================================= */

export async function putRow(table, pkName, pkValue, cols) {
  const ts = Date.now();

  const op = {
    op_id: uuidv4(),
    table,
    pkName,
    pkValue: String(pkValue),
    opType: "PUT",
    payload: cols,
    ts
  };

  buildRing();
  const members = getMembers();
  const N = Math.max(1, members.length);
  const W = Math.max(1, Math.ceil(N / 2));

  const targets = ring.getNodesForKey(`${table}:${pkValue}`, N);

  let success = 0;

  await Promise.all(
    targets.map(async (t) => {
      try {
        const r = await sendRpc(t.zmq, { type: "APPLY_OP", op }, 5000);
        if (r?.ok) success++;
      } catch {
        // replica down → ignored (eventual consistency)
      }
    })
  );

  if (success >= W) {
    return { ok: true, successes: success, required: W };
  }

  return {
    ok: false,
    error: "write quorum not achieved",
    successes: success,
    required: W
  };
}

/* =============================================================================
   GET (READ + READ REPAIR)
============================================================================= */

export async function getRow(table, pkName, pkValue) {
  buildRing();
  const members = getMembers();
  const N = Math.max(1, members.length);
  const R = Math.max(1, Math.ceil(N / 2));

  const targets = ring.getNodesForKey(`${table}:${pkValue}`, N);

  const responses = await Promise.all(
    targets.map(async (t) => {
      try {
        const r = await sendRpc(
          t.zmq,
          { type: "GET_ROW", table, pkName, pkValue },
          4000
        );
        if (r?.ok && r.found) return r.row;
        return null;
      } catch {
        return null;
      }
    })
  );

  const rows = responses.filter(Boolean);
  if (rows.length < R) return null;

  // Last-Write-Wins
  let best = rows[0];
  for (const r of rows) {
    if (Number(r.updated_at || 0) > Number(best.updated_at || 0)) {
      best = r;
    }
  }

  /* ---------------- READ REPAIR ---------------- */
  const repairOp = {
    op_id: uuidv4(),
    table,
    pkName,
    pkValue: String(pkValue),
    opType: "PUT",
    payload: best,
    ts: Number(best.updated_at || Date.now())
  };

  responses.forEach((row, i) => {
    if (!row || Number(row.updated_at || 0) < repairOp.ts) {
      sendRpc(targets[i].zmq, { type: "APPLY_OP", op: repairOp })
        .catch(() => { });
    }
  });

  return best;
}

/* =============================================================================
   QUERY (SCAN)
============================================================================= */

export async function queryTable(table, where = {}) {
  buildRing();
  const members = getMembers();
  const N = Math.max(1, members.length);

  const targets = ring.getNodesForKey(table, N);

  const results = await Promise.all(
    targets.map(async (t) => {
      try {
        const r = await sendRpc(
          t.zmq,
          { type: "QUERY", table, where },
          4000
        );
        return r?.ok ? r.rows || [] : [];
      } catch {
        return [];
      }
    })
  );

  const merged = results.flat();

  // Deduplicate by PK using LWW
  const map = new Map();
  for (const row of merged) {
    const ts = Number(row.updated_at || 0);
    const cur = map.get(row.id);
    if (!cur || ts > Number(cur.updated_at || 0)) {
      map.set(row.id, row);
    }
  }

  return Array.from(map.values());
}

/* =============================================================================
   DELETE
============================================================================= */

export async function deleteRow(table, pkName, pkValue) {
  const ts = Date.now();

  const op = {
    op_id: uuidv4(),
    table,
    pkName,
    pkValue: String(pkValue),
    opType: "DELETE",
    payload: {},
    ts
  };

  buildRing();
  const members = getMembers();
  const N = Math.max(1, members.length);
  const W = Math.max(1, Math.ceil(N / 2));

  const targets = ring.getNodesForKey(`${table}:${pkValue}`, N);

  let success = 0;

  await Promise.all(
    targets.map(async (t) => {
      try {
        const r = await sendRpc(t.zmq, { type: "APPLY_OP", op }, 5000);
        if (r?.ok) success++;
      } catch {
        // ignore
      }
    })
  );

  if (success >= W) {
    return { ok: true, successes: success, required: W };
  }

  return {
    ok: false,
    error: "delete quorum not achieved",
    successes: success,
    required: W
  };
}
