/**
 * =============================================================================
 * STORAGE NODE — Dynamo Replica (Oplog + LWW)
 * =============================================================================
 *
 * Responsibilities:
 *  - Accept replicated operations via APPLY_OP
 *  - Ensure idempotency using oplog (op_id)
 *  - Enforce Last-Write-Wins using updated_at
 *  - Serve reads (GET_ROW / QUERY)
 *  - Serve oplog sync (FETCH_OPLOG_SINCE)
 *
 * =============================================================================
 */

import zmq from "zeromq";
import { pool } from "./database/db.js";
import dotenv from "dotenv";
dotenv.config();

/* ------------------------------------------------------------------
   Safe SQL identifier
------------------------------------------------------------------ */
function ident(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

/* ------------------------------------------------------------------
   APPLY OP (idempotent + LWW)
------------------------------------------------------------------ */
export async function applyOpToLocalDB(op) {
  const { op_id, table, pkName, pkValue, opType, payload, ts } = op;
  if (!op_id) return { ok: false, error: "missing_op_id" };

  /* -------------------- 1. Oplog idempotency -------------------- */
  const ins = await pool.query(
    `
    INSERT INTO oplog (op_id, table_name, pk_name, pk_value, op_type, payload, ts)
    VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
    ON CONFLICT (op_id) DO NOTHING
    RETURNING op_id
    `,
    [
      op_id,
      table,
      pkName,
      String(pkValue),
      opType,
      JSON.stringify(payload || {}),
      ts
    ]
  );

  // already applied
  if (ins.rowCount === 0) {
    return { ok: true, applied: false, reason: "duplicate" };
  }

  /* -------------------- 2. Check existing version -------------------- */
  const existing = await pool.query(
    `SELECT updated_at FROM ${ident(table)} WHERE ${ident(pkName)} = $1`,
    [pkValue]
  );

  const existingTs =
    existing.rows.length > 0
      ? Number(existing.rows[0].updated_at || 0)
      : null;

  if (existingTs !== null && ts < existingTs) {
    return { ok: true, applied: false, reason: "stale" };
  }

  /* -------------------- 3. PUT -------------------- */
  if (opType === "PUT") {
    const cols = { ...(payload || {}), updated_at: ts };
    const colNames = Object.keys(cols);
    const allCols = [...new Set([...colNames, pkName])];

    const placeholders = allCols.map((_, i) => `$${i + 1}`).join(", ");
    const values = allCols.map(c => (c === pkName ? pkValue : cols[c]));

    const setClause = colNames
      .map(c => `${ident(c)} = EXCLUDED.${ident(c)}`)
      .join(", ");

    const sql = `
      INSERT INTO ${ident(table)} (${allCols.map(ident).join(", ")})
      VALUES (${placeholders})
      ON CONFLICT (${ident(pkName)}) DO UPDATE
        SET ${setClause}
        WHERE COALESCE(${ident(table)}.updated_at, 0) <= EXCLUDED.updated_at
    `;

    await pool.query(sql, values);
    return { ok: true, applied: true };
  }

  /* -------------------- 4. DELETE (tombstone) -------------------- */
  if (opType === "DELETE") {
    await pool.query(
      `
      UPDATE ${ident(table)}
      SET deleted = $1, updated_at = $1
      WHERE ${ident(pkName)} = $2
        AND COALESCE(updated_at, 0) <= $1
      `,
      [ts, pkValue]
    );
    return { ok: true, applied: true };
  }

  return { ok: false, error: "unknown_op_type" };
}

/* ------------------------------------------------------------------
   START STORAGE NODE
------------------------------------------------------------------ */
export async function startStorageNode(
  bindAddress = `tcp://0.0.0.0:${process.env.RPC_PORT || 6000}`
) {
  const rep = new zmq.Reply();
  await rep.bind(bindAddress);
  console.log("Storage node listening on", bindAddress);

  for await (const [buf] of rep) {
    try {
      const msg = JSON.parse(buf.toString());

      if (msg.type === "APPLY_OP") {
        const res = await applyOpToLocalDB(msg.op);
        await rep.send(JSON.stringify(res));
        continue;
      }

      if (msg.type === "GET_ROW") {
        const { table, pkName, pkValue } = msg;
        const r = await pool.query(
          `SELECT * FROM ${ident(table)} WHERE ${ident(pkName)} = $1`,
          [pkValue]
        );
        await rep.send(JSON.stringify(
          r.rows.length
            ? { ok: true, found: true, row: r.rows[0] }
            : { ok: true, found: false }
        ));
        continue;
      }

      if (msg.type === "QUERY") {
        const { table, where = {} } = msg;
        const cols = Object.keys(where);
        const vals = Object.values(where);

        let sql = `SELECT * FROM ${ident(table)}`;
        if (cols.length) {
          sql += " WHERE " + cols.map((c, i) => `${ident(c)} = $${i + 1}`).join(" AND ");
        }

        const r = await pool.query(sql, vals);
        await rep.send(JSON.stringify({ ok: true, rows: r.rows }));
        continue;
      }

      /* ================= FETCH_OPLOG_SINCE ================= */
      if (msg.type === "FETCH_OPLOG_SINCE") {
        const since = Number(msg.since || 0);
        const limit = Number(msg.limit || 200);

        const r = await pool.query(
          `
          SELECT op_id, table_name, pk_name, pk_value, op_type, payload, ts
          FROM oplog
          WHERE ts > $1
          ORDER BY ts ASC, op_id ASC
          LIMIT $2
          `,
          [since, limit]
        );

        await rep.send(JSON.stringify({ ok: true, rows: r.rows }));
        continue;
      }

      await rep.send(JSON.stringify({ ok: false, error: "unknown_type" }));
    } catch (err) {
      console.error("StorageNode error:", err);
      try { await rep.send(JSON.stringify({ ok: false, error: err.message })); } catch { }
    }
  }
}
