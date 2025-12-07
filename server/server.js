/**
 * =============================================================================
 *  SERVER ENTRYPOINT — STARTS ALL COMPONENTS IN A WORKER CONTAINER
 * =============================================================================
 *
 * Each container in your Dynamo-style cluster runs THREE subsystems:
 *
 *   1. Storage Node      → Handles replicated data using PUT/GET/QUERY/DELETE.
 *   2. Worker Node       → Handles HTTP requests forwarded by the LB (logic tier).
 *   3. Hinted Handoff    → Re-sends missed writes to nodes that were down.
 *
 * This file initializes all three in the correct order.
 *
 * The Worker container therefore provides:
 *   - Local persistent storage logic (Postgres)
 *   - Application-level logic routing (dispatchRequest)
 *   - Background reliability mechanism (hinted handoff)
 *
 * =============================================================================
 */

import { startStorageNode } from "./src/storage_node.js";
import { startWorker } from "./src/server_worker.js";
import { replayHintsLoop } from "./src/hinted_handoff.js";
import dotenv from "dotenv";
import os from "os";

dotenv.config();

/**
 * RPC_PORT defines where the storage node listens for RPC commands.
 * All nodes expose a REP socket at tcp://<hostname>:RPC_PORT.
 *
 * Example:
 *   rpcPort = 6000 → "tcp://0.0.0.0:6000"
 */
const rpcPort = process.env.RPC_PORT || 6000;
const rpcAddr = `tcp://0.0.0.0:${rpcPort}`;

/**
 * =============================================================================
 * 1. START STORAGE NODE
 * =============================================================================
 *
 * The storage node uses a ZMQ REP socket and talks directly to other workers
 * via coordinator.js → sendRpc(). It receives commands like:
 *
 *   - PUT_ROW
 *   - GET_ROW
 *   - QUERY
 *   - DELETE_ROW
 *
 * It reads/writes to Postgres and enforces last-write-wins via timestamps.
 */
startStorageNode(rpcAddr).catch((e) =>
  console.error("storage_node error", e)
);

/**
 * =============================================================================
 * 2. START HINTED HANDOFF REPLAY LOOP
 * =============================================================================
 *
 * Every time a node fails to accept a replication write, the write is stored
 * in the `hinted_handoff` table in Postgres.
 *
 * replayHintsLoop():
 *   - Runs forever in the background
 *   - Periodically attempts to resend these writes
 *   - Deletes hints once successfully delivered
 *
 * poll interval: 5000 ms (5 seconds)
 */
replayHintsLoop(5000).catch((e) =>
  console.error("hint replay error", e)
);

/**
 * =============================================================================
 * 3. START WORKER (APPLICATION LOGIC TIER)
 * =============================================================================
 *
 * The Worker:
 *   - Connects to the LB (ZeroMQ ROUTER backend)
 *   - Receives HTTP requests as JSON frames
 *   - Calls dispatchRequest() to execute app logic
 *   - Sends back HTTP-friendly response objects
 *
 * LB_BACKEND_ADDR typically resolves to:
 *    "tcp://lb:7000"
 *
 * This is the core of your application’s routing and business logic execution.
 */
startWorker(process.env.LB_BACKEND_ADDR || "tcp://lb:7000").catch((e) =>
  console.error("worker error", e)
);

/**
 * =============================================================================
 * 4. LOG INITIALIZATION
 * =============================================================================
 *
 * Each worker displays its container hostname for debugging.
 * Useful for identifying which instance handled a request.
 */
console.log("Worker container started:", os.hostname());
