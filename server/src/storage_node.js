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

import zmq from "zeromq";
import { pool } from "./database/db.js";
import dotenv from "dotenv";
dotenv.config();

/**
 * Start a storage node server.
 *
 * Each worker exposes an RPC endpoint:
 *     tcp://hostname:<RPC_PORT>
 *
 * The coordinator contacts this node when:
 *   - Writing replicated rows (PUT_ROW)
 *   - Reading values (GET_ROW)
 *   - Querying a table (QUERY)
 *   - Deleting an item (DELETE_ROW)
 */
export async function startStorageNode(
  bindAddress = `tcp://0.0.0.0:${process.env.RPC_PORT || 6000}`
) {
  /**
   * ---------------------------------------------------------------------------
   * 1. Create ZMQ REPLY socket
   * ---------------------------------------------------------------------------
   *
   * This socket processes *one request at a time* in strict REQ/REP semantics.
   * Every incoming message MUST be followed by exactly one reply.
   */
  const rep = new zmq.Reply();
  await rep.bind(bindAddress);

  console.log("Storage node REP bound at", bindAddress);

  /**
   * ---------------------------------------------------------------------------
   * 2. Main RPC handling loop
   * ---------------------------------------------------------------------------
   *
   * This is the heart of the per-node data store.
   * For each incoming message:
   *   - Decode the JSON
   *   - Match msg.type
   *   - Apply logic
   *   - Reply with { ok: true/... }
   */
  for await (const [buf] of rep) {
    try {
      const msg = JSON.parse(buf.toString());

      if (!msg.type) {
        await rep.send(JSON.stringify({ ok: false, error: "invalid msg" }));
        continue;
      }

      /**
       * ======================================================================
       *  PUT_ROW — insert or update a key with last-write-wins
       * ======================================================================
       *
       * Coordinator ensures the write is replicated across N workers.
       * Each worker stores:
       *   - The row data
       *   - updated_at timestamp (used for LWW resolution)
       */
      if (msg.type === "PUT_ROW") {
        const { table, pkName, pkValue, cols, meta } = msg;

        // Client-provided updated_at is forbidden — only storage node controls it.
        const cleanCols = { ...cols };
        delete cleanCols.updated_at;

        const incomingTs = Number(meta?.ts || Date.now());

        /**
         * Check if row already exists.
         */
        const existing = await pool.query(
          `SELECT ${pkName}, updated_at FROM ${table} WHERE ${pkName} = $1`,
          [pkValue]
        );

        /**
         * ================================
         * CASE 1: INSERT
         * ================================
         */
        if (existing.rows.length === 0) {
          const colNames = Object.keys(cleanCols).concat(["updated_at"]);
          const placeholders = colNames.map((_, i) => `$${i + 1}`).join(", ");
          const values = Object.values(cleanCols).concat([incomingTs]);

          const sql = `
            INSERT INTO ${table} (${colNames.join(", ")})
            VALUES (${placeholders})
          `;

          try {
            await pool.query(sql, values);
          } catch (err) {
            /**
             * Duplicate key — another writer already inserted it.
             * We treat this as "not applied", but not an error.
             */
            if (err.code === "23505") {
              await rep.send(
                JSON.stringify({ ok: true, applied: false, reason: "exists" })
              );
              continue;
            }
            throw err;
          }

          await rep.send(JSON.stringify({ ok: true, applied: true }));
          continue;
        }

        /**
         * ================================
         * CASE 2: UPDATE (LWW)
         * ================================
         */
        const existingTs = Number(existing.rows[0].updated_at || 0);

        // Stale writes are rejected.
        if (incomingTs < existingTs) {
          await rep.send(
            JSON.stringify({ ok: true, applied: false, reason: "stale" })
          );
          continue;
        }

        /**
         * Construct safe UPDATE query.
         *
         * updated_at is assigned ONLY ONCE, preventing the
         * "multiple assignments to updated_at" SQL error.
         */
        const setPairs = Object.keys(cleanCols)
          .map((c, i) => `${c} = $${i + 1}`)
          .join(", ");

        const values = Object.values(cleanCols).concat([incomingTs, pkValue]);

        const sql = `
          UPDATE ${table}
          SET ${setPairs}, updated_at = $${Object.keys(cleanCols).length + 1}
          WHERE ${pkName} = $${Object.keys(cleanCols).length + 2}
        `;

        await pool.query(sql, values);

        await rep.send(JSON.stringify({ ok: true, applied: true }));
        continue;
      }

      /**
       * ======================================================================
       *  GET_ROW — fetch the most recent version of a specific key
       * ======================================================================
       */
      if (msg.type === "GET_ROW") {
        const { table, pkName, pkValue } = msg;

        const { rows } = await pool.query(
          `SELECT * FROM ${table} WHERE ${pkName} = $1`,
          [pkValue]
        );

        if (rows.length === 0)
          await rep.send(JSON.stringify({ ok: true, found: false }));
        else
          await rep.send(
            JSON.stringify({ ok: true, found: true, row: rows[0] })
          );

        continue;
      }

      /**
       * ======================================================================
       *  QUERY — SELECT * FROM table WHERE <fields match>
       * ======================================================================
       *
       * Coordinator merges responses from N replicas, deduplicates by PK,
       * and resolves conflicts using updated_at timestamps.
       */
      if (msg.type === "QUERY") {
        const { table, where } = msg;

        const keys = Object.keys(where || {});
        const vals = Object.values(where || {});

        let sql = `SELECT * FROM ${table}`;
        if (keys.length > 0) {
          const clauses = keys.map((k, i) => `${k} = $${i + 1}`).join(" AND ");
          sql += ` WHERE ${clauses}`;
        }

        const { rows } = await pool.query(sql, vals);

        await rep.send(JSON.stringify({ ok: true, rows }));
        continue;
      }

      /**
       * ======================================================================
       *  DELETE_ROW — delete if and only if write timestamp dominates
       * ======================================================================
       *
       * This matches normal Dynamo delete semantics since deletes also carry
       * timestamps and require quorum.
       */
      if (msg.type === "DELETE_ROW") {
        const { table, pkName, pkValue, meta } = msg;
        const incomingTs = Number(meta?.ts || Date.now());

        const { rows } = await pool.query(
          `SELECT updated_at FROM ${table} WHERE ${pkName} = $1`,
          [pkValue]
        );

        /**
         * If it does not exist → delete is trivially applied.
         */
        if (rows.length === 0) {
          await rep.send(JSON.stringify({ ok: true, applied: true }));
          continue;
        }

        const existingTs = Number(rows[0].updated_at || 0);

        // Reject stale deletes
        if (incomingTs < existingTs) {
          await rep.send(
            JSON.stringify({ ok: true, applied: false, reason: "stale" })
          );
          continue;
        }

        await pool.query(
          `DELETE FROM ${table} WHERE ${pkName} = $1`,
          [pkValue]
        );

        await rep.send(JSON.stringify({ ok: true, applied: true }));
        continue;
      }

      /**
       * ======================================================================
       * Unknown RPC type
       * ======================================================================
       */
      await rep.send(JSON.stringify({ ok: false, error: "unknown type" }));
    } catch (err) {
      /**
       * ======================================================================
       * SAFETY: Even if something crashes, always respond.
       * ======================================================================
       *
       * REQ/REP MUST maintain strict alternation — failure to reply kills socket.
       */
      console.error("storage_node handler error", err);
      try {
        await rep.send(JSON.stringify({ ok: false, error: String(err) }));
      } catch { }
    }
  }
}
