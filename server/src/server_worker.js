/**
 * =============================================================================
 * WORKER PROCESS (Dynamo Node)
 * =============================================================================
 *
 * Handles:
 *   - ZMQ DEALER → receives RPC frames from LB
 *   - Dispatches application logic (dispatchRequest)
 *   - Sends back HTTP-friendly responses
 * 
 * Does NOT:
 *   - Manage any database logic (storage_node does that)
 *   - Start its own DB (start_with_postgres.sh handles that)
 * =============================================================================
 */

import zmq from "zeromq";
import dotenv from "dotenv";
import os from "os";
import { dispatchRequest } from "./express_handlers.js";
import { registerSelf, startHeartbeat } from "./membership_dynamic.js";

dotenv.config();

export async function startWorker(
  lbBackendAddr = process.env.LB_BACKEND_ADDR || "tcp://lb:7000"
) {
  const worker = new zmq.Dealer();

  await worker.connect(lbBackendAddr);
  console.log("Worker connected to LB backend at", lbBackendAddr);

  /**
   * Identify ourselves to LB
   */
  try {
    await worker.send(JSON.stringify({ type: "HELLO" }));
  } catch (e) {
    console.error("Worker hello failed:", e);
  }

  /**
   * Register in membership ring
   */
  const hostname = os.hostname();
  const rpcPort = process.env.RPC_PORT || 6000;
  const rpcAddr = `tcp://${hostname}:${rpcPort}`;
  const dbUrl = process.env.DATABASE_URL;

  try {
    registerSelf(hostname, rpcAddr, dbUrl);
    startHeartbeat(dbUrl);
    console.log(`Registered in membership: ${hostname} → ${rpcAddr}`);
  } catch (err) {
    console.error("membership registerSelf error:", err);
  }

  /**
   * Main dealer loop
   */
  for await (const frames of worker) {
    try {
      const payloadFrame = frames[frames.length - 1];
      const text = payloadFrame.toString();

      let req;
      try {
        req = JSON.parse(text);
      } catch (e) {
        console.error("Invalid JSON from LB:", text);
        await worker.send(
          JSON.stringify({
            id: Date.now().toString(36),
            status: 400,
            body: { error: "invalid json" }
          })
        );
        continue;
      }

      if (typeof req.body === "string") {
        try {
          req.body = JSON.parse(req.body);
        } catch { }
      }

      let resp;
      try {
        resp = await dispatchRequest(req);
      } catch (err) {
        console.error("dispatchRequest threw:", err);
        resp = { status: 500, body: { error: "internal server error" } };
      }

      if (!resp || typeof resp !== "object") {
        resp = { status: 200, body: resp ?? {} };
      }

      resp.id = req.id;
      resp.status ??= 200;
      resp.body ??= {};

      await worker.send(JSON.stringify(resp));
    } catch (err) {
      console.error("Worker loop fatal error:", err);

      try {
        await worker.send(
          JSON.stringify({
            id: Date.now().toString(36),
            status: 500,
            body: { error: "worker error" }
          })
        );
      } catch (err2) {
        console.error("Failed sending fallback response:", err2);
      }
    }
  }
}
