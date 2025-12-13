/**
 * =============================================================================
 *  SERVER ENTRYPOINT — WORKER CONTAINER
 * =============================================================================
 *
 * Each worker container runs THREE logical components:
 *
 *   1. Storage Node
 *      - Owns local Postgres database
 *      - Applies replicated operations (APPLY_OP)
 *      - Serves GET / QUERY RPCs
 *
 *   2. Oplog Anti-Entropy Loop
 *      - Periodically pulls missing operations from peers
 *      - Ensures eventual consistency after failures
 *
 *   3. Worker (Application Logic Tier)
 *      - Receives HTTP requests from the Load Balancer (via ZMQ)
 *      - Executes business logic
 *      - Uses coordinator.js for Dynamo-style reads/writes
 *
 * IMPORTANT:
 *   - This system DOES NOT use hinted handoff.
 *   - The oplog + anti-entropy loop fully replaces it.
 *
 * =============================================================================
 */

import { startStorageNode } from "./src/storage_node.js";
import { startWorker } from "./src/server_worker.js";
import { oplogPullLoop } from "./src/oplog_replay.js";
import dotenv from "dotenv";
import os from "os";

dotenv.config();

/**
 * RPC_PORT defines where the storage node listens for RPC commands.
 * All workers expose:
 *
 *   tcp://<hostname>:RPC_PORT
 */
const rpcPort = process.env.RPC_PORT || 6000;
const rpcAddr = `tcp://0.0.0.0:${rpcPort}`;

/**
 * =============================================================================
 * 1. START STORAGE NODE
 * =============================================================================
 *
 * The storage node:
 *   - Applies oplog operations (APPLY_OP)
 *   - Answers GET_ROW / QUERY
 *   - Stores all state in Postgres
 */
startStorageNode(rpcAddr).catch((e) =>
  console.error("storage_node error:", e)
);

/**
 * =============================================================================
 * 2. START OPLOG ANTI-ENTROPY LOOP
 * =============================================================================
 *
 * Periodically:
 *   - Asks peers for oplog entries newer than local max(ts)
 *   - Applies them idempotently
 *
 * This guarantees:
 *   - Recovery after node failures
 *   - Convergence across replicas
 *   - No duplicate writes
 */
oplogPullLoop().catch((e) =>
  console.error("oplog pull loop error:", e)
);

/**
 * =============================================================================
 * 3. START WORKER (APPLICATION LOGIC)
 * =============================================================================
 *
 * The worker:
 *   - Connects to the Load Balancer (ROUTER socket)
 *   - Receives HTTP requests as JSON
 *   - Executes dispatchRequest()
 *   - Returns { status, body }
 */
startWorker(process.env.LB_BACKEND_ADDR || "tcp://lb:7000").catch((e) =>
  console.error("worker error:", e)
);

/**
 * =============================================================================
 * 4. LOG STARTUP
 * =============================================================================
 */
console.log("Worker container started:", os.hostname());
