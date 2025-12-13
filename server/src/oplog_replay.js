import { pool } from "./database/db.js";
import { sendRpc } from "./zmq_comm.js";
import { getMembers } from "./membership_dynamic.js";
import { applyOpToLocalDB } from "./storage_node.js";
import dotenv from "dotenv";
dotenv.config();

/**
 * ============================================================================
 * OPLOG ANTI-ENTROPY PULL LOOP
 * ----------------------------------------------------------------------------
 * Periodically pulls missing oplog entries from peers and applies them locally.
 * This is the ONLY background consistency mechanism required.
 * ============================================================================
 */
export async function oplogPullLoop(intervalMs = 5000) {

    // Wait for DB
    while (true) {
        try {
            await pool.query("SELECT 1");
            break;
        } catch {
            await new Promise(r => setTimeout(r, 2000));
        }
    }

    while (true) {
        try {
            const { rows } = await pool.query(
                `SELECT COALESCE(MAX(ts), 0) AS last_ts FROM oplog`
            );
            const lastTs = Number(rows[0].last_ts || 0);

            const members = getMembers();

            for (const m of members) {
                if (m.id === process.env.NODE_ID) continue;

                const resp = await sendRpc(m.zmq, {
                    type: "FETCH_OPLOG_SINCE",
                    since: lastTs,
                    limit: 500
                }, 5000);

                if (!resp || !resp.ok) continue;

                for (const row of resp.rows) {
                    await applyOpToLocalDB({
                        table: row.table_name,
                        pkName: row.pk_name,
                        pkValue: row.pk_value,
                        opType: row.op_type,
                        payload: row.payload,
                        ts: row.ts
                    });
                }
            }

        } catch (err) {
            console.error("oplogPullLoop error:", err);
        }

        await new Promise(r => setTimeout(r, intervalMs));
    }
}
