/**
 * =============================================================================
 *  STORAGE NODE (Dynamo Replica)
 * =============================================================================
 *
 * Each worker process ALSO runs a "storage node":
 *   - It exposes a ZeroMQ REPLY socket.
 *   - Coordinator nodes talk to this storage server via sendRpc().
 *   - It handles PUT / GET / QUERY / DELETE for a *single node's* data slice.
 *
 * This is effectively the per-node backend in a Dynamo-style distributed DB.
 *
 * Key Features Implemented:
 * -------------------------
 * ✔ Last-write-wins conflict resolution (timestamp-based)
 * ✔ Safe upserts (avoids double-updating "updated_at")
 * ✔ Hinted handoff compatible (PUT retries)
 * ✔ Supports full SELECT queries for aggregation
 * ✔ Rejects stale writes properly
 *
 * =============================================================================
 */
/**
 * =============================================================================
 *  STORAGE NODE (Dynamo Replica for PostgreSQL)
 * =============================================================================
 */

import zmq from "zeromq";
import { pool } from "./database/db.js";
import dotenv from "dotenv";
dotenv.config();

/**
 * Safely quote SQL identifiers (table names, column names)
 * Prevents injection from column/table names.
 */
function ident(name) {
  return `"${name.replace(/"/g, '""')}"`;
}

export async function startStorageNode(
  bindAddress = `tcp://0.0.0.0:${process.env.RPC_PORT || 6000}`
) {
  const rep = new zmq.Reply();
  await rep.bind(bindAddress);

  console.log("Storage node listening on", bindAddress);

  for await (const [buf] of rep) {
    try {
      const msg = JSON.parse(buf.toString());

      if (!msg.type) {
        await rep.send(JSON.stringify({ ok: false, error: "invalid msg" }));
        continue;
      }

      /* ================================================================
       * PUT_ROW — INSERT or UPDATE (Last-Write-Wins)
       * ================================================================ */
      if (msg.type === "PUT_ROW") {
        const { table, pkName, pkValue, cols, meta } = msg;

        const clean = { ...cols };
        delete clean.updated_at; // forbidden

        const incomingTs = Number(meta?.ts || Date.now());

        // 1. Read existing row timestamp
        const existing = await pool.query(
          `SELECT updated_at FROM ${ident(table)} WHERE ${ident(pkName)} = $1`,
          [pkValue]
        );

        /* ======================= INSERT ======================= */
        if (existing.rows.length === 0) {
          const colNames = Object.keys(clean);

          // Ensure PK is present ONLY once
          if (!colNames.includes(pkName)) colNames.push(pkName);

          // Always include updated_at
          colNames.push("updated_at");

          const placeholders = colNames
            .map((_, i) => `$${i + 1}`)
            .join(", ");

          const values = colNames.map((col) => {
            if (col === pkName) return pkValue;
            if (col === "updated_at") return incomingTs;
            return clean[col];
          });

          const sql = `
            INSERT INTO ${ident(table)}
              (${colNames.map(ident).join(", ")})
            VALUES
              (${placeholders})
          `;

          try {
            await pool.query(sql, values);
          } catch (e) {
            // Duplicate primary key
            if (e.code === "23505") {
              await rep.send(
                JSON.stringify({ ok: true, applied: false, reason: "exists" })
              );
              continue;
            }
            throw e;
          }

          await rep.send(JSON.stringify({ ok: true, applied: true }));
          continue;
        }

        /* ======================= UPDATE ======================= */

        const existingTs = Number(existing.rows[0].updated_at);
        if (incomingTs < existingTs) {
          await rep.send(
            JSON.stringify({ ok: true, applied: false, reason: "stale" })
          );
          continue;
        }

        const colNames = Object.keys(clean);

        const setClause = colNames
          .map((c, i) => `${ident(c)} = $${i + 1}`)
          .join(", ");

        const values = colNames.map((c) => clean[c]);

        // add updated_at + pkValue
        values.push(incomingTs, pkValue);

        const sql = `
          UPDATE ${ident(table)}
          SET ${setClause}${setClause ? ", " : ""}updated_at = $${colNames.length + 1}
          WHERE ${ident(pkName)} = $${colNames.length + 2}
        `;

        await pool.query(sql, values);

        await rep.send(JSON.stringify({ ok: true, applied: true }));
        continue;
      }

      /* ================================================================
       * GET_ROW
       * ================================================================ */
      if (msg.type === "GET_ROW") {
        const { table, pkName, pkValue } = msg;

        const sql = `
          SELECT * FROM ${ident(table)}
          WHERE ${ident(pkName)} = $1
        `;

        const result = await pool.query(sql, [pkValue]);

        if (result.rows.length === 0)
          await rep.send(JSON.stringify({ ok: true, found: false }));
        else
          await rep.send(
            JSON.stringify({ ok: true, found: true, row: result.rows[0] })
          );

        continue;
      }

      /* ================================================================
       * QUERY
       * ================================================================ */
      if (msg.type === "QUERY") {
        const { table, where } = msg;

        const colNames = Object.keys(where || {});
        const values = Object.values(where || {});

        let sql = `SELECT * FROM ${ident(table)}`;
        if (colNames.length > 0) {
          const clause = colNames
            .map((c, i) => `${ident(c)} = $${i + 1}`)
            .join(" AND ");
          sql += ` WHERE ${clause}`;
        }

        const result = await pool.query(sql, values);
        await rep.send(JSON.stringify({ ok: true, rows: result.rows }));
        continue;
      }

      /* ================================================================
       * DELETE_ROW
       * ================================================================ */
      if (msg.type === "DELETE_ROW") {
        const { table, pkName, pkValue, meta } = msg;

        const incomingTs = Number(meta?.ts || Date.now());

        const result = await pool.query(
          `SELECT updated_at FROM ${ident(table)} WHERE ${ident(pkName)} = $1`,
          [pkValue]
        );

        if (result.rows.length === 0) {
          await rep.send(JSON.stringify({ ok: true, applied: true }));
          continue;
        }

        const existingTs = Number(result.rows[0].updated_at);

        if (incomingTs < existingTs) {
          await rep.send(
            JSON.stringify({ ok: true, applied: false, reason: "stale" })
          );
          continue;
        }

        await pool.query(
          `DELETE FROM ${ident(table)} WHERE ${ident(pkName)} = $1`,
          [pkValue]
        );

        await rep.send(JSON.stringify({ ok: true, applied: true }));
        continue;
      }

      /* ================================================================
       * UNKNOWN
       * ================================================================ */
      await rep.send(JSON.stringify({ ok: false, error: "unknown type" }));
    } catch (err) {
      console.error("StorageNode error:", err);
      await rep.send(JSON.stringify({ ok: false, error: String(err) }));
    }
  }
}
