/**
 * =====================================================================
 * HINTED HANDOFF IMPLEMENTATION
 * ---------------------------------------------------------------------
 * When a write operation fails because a replica node is down or
 * unreachable, Dynamo stores a "hint" locally so the write can be
 * replayed later once the node becomes available.
 *
 * This file provides:
 *   1. enqueueHint(...) → store a failed write for later replay
 *   2. replayHintsLoop(...) → background loop that retries delivery
 *
 * Hints are stored in PostgreSQL (table: hinted_handoff).
 * Each row contains:
 *   - target_node  → ID of the failed replica
 *   - payload      → Dynamo PUT/DELETE RPC message to retry sending
 * =====================================================================
 */

import { pool } from "./database/db.js";
import { sendRpc } from "./zmq_comm.js";

/**
 * =====================================================================
 * enqueueHint(targetNodeId, targetZmqAddress, payload)
 * ---------------------------------------------------------------------
 * Called whenever a Dynamo write fails to reach a replica node.
 *
 * We store the original RPC payload so it can be replayed later.
 *
 * @param {string} targetNodeId         - The replica that failed
 * @param {string} targetZmqAddress     - Its ZMQ endpoint (tcp://...)
 * @param {object} payload              - The RPC message (PUT_ROW, DELETE_ROW)
 * =====================================================================
 */
export async function enqueueHint(targetNodeId, targetZmqAddress, payload) {
  try {
    // Store hint in DB (Postgres)
    await pool.query(
      `INSERT INTO hinted_handoff (target_node, payload)
       VALUES ($1, $2)`,
      [targetNodeId, payload]
    );
  } catch (err) {
    console.error("enqueueHint error", err);
  }
}

/**
 * =====================================================================
 * replayHintsLoop(pollIntervalMs = 5000)
 * ---------------------------------------------------------------------
 * Long-running background process executed inside each worker node.
 *
 * Responsibilities:
 *   1. Wait until Postgres is ready
 *   2. Every X seconds:
 *        - Fetch pending hints
 *        - Attempt RPC delivery to the original target replica
 *        - If successful → remove the hint from DB
 *        - If failed → keep hint for future retries
 *
 * Hints are replayed in batches (limit 50 per cycle) for stability.
 *
 * @param {number} pollIntervalMs  - How often to retry (default 5 seconds)
 * =====================================================================
 */
export async function replayHintsLoop(pollIntervalMs = 5000) {

  /* -----------------------------------------
   * Step 1: Wait for Postgres to come online
   * ----------------------------------------- */
  while (true) {
    try {
      await pool.query("SELECT 1");
      console.log("Postgres ready");
      break;  // DB connection succeeded
    } catch {
      console.log("Postgres not ready, retrying in 2s...");
      await new Promise(res => setTimeout(res, 2000));
    }
  }

  /* -----------------------------------------
   * Step 2: Forever replay hints
   * ----------------------------------------- */
  while (true) {
    try {
      // Fetch oldest 50 hints
      const { rows } = await pool.query(`
        SELECT id, target_node, payload
        FROM hinted_handoff
        ORDER BY id
        LIMIT 50
      `);

      for (const hint of rows) {

        const payload = hint.payload;

        /**
         * The payload contains a hidden field "_targetZmq"
         * added by coordinator.js so we know where to resend it.
         * Fallback: try legacy field "_target".
         */
        const targetZmq =
          payload._targetZmq ||
          payload._target ||
          null;

        if (!targetZmq) {
          // No known destination — cannot replay
          continue;
        }

        try {
          // Attempt RPC replay
          const resp = await sendRpc(targetZmq, payload);

          // If replica node accepted the write, delete the hint
          if (resp && resp.ok) {
            await pool.query(
              `DELETE FROM hinted_handoff WHERE id = $1`,
              [hint.id]
            );
          }

        } catch (err) {
          // Node still offline → keep hint for later
          // (Do not delete from DB)
        }
      }

    } catch (err) {
      console.error("replayHintsLoop error", err);
    }

    // Sleep until next replay cycle
    await new Promise(res => setTimeout(res, pollIntervalMs));
  }
}
