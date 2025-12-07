/**
 * =============================================================================
 * WORKER PROCESS (Dynamo Node)
 * =============================================================================
 *
 * This module represents a SINGLE worker node in the distributed system.
 *
 * Each worker:
 *   - Connects to the Load Balancer’s ZMQ ROUTER socket (as a DEALER).
 *   - Receives HTTP-translated RPC requests from LB.
 *   - Dispatches them to your application logic (`dispatchRequest`).
 *   - Sends a reply back, tagged with the same correlation ID.
 *
 * IMPORTANT NOTES ABOUT ZMQ ROUTER/DEALER:
 * ---------------------------------------
 * - The LB uses a ROUTER socket → identifies each worker by its ZMQ identity.
 * - Workers use DEALER sockets → identity is managed by ZMQ automatically.
 * - Workers *must send something early* (HELLO) so LB records their identity.
 *
 * - ROUTER sends messages as multipart: [workerIdentity, payload]
 * - DEALER receives only payload frames (identity is handled implicitly).
 *
 * - We always treat the LAST frame as the actual JSON content.
 *
 * ============================================================================
 */

import zmq from "zeromq";
import dotenv from "dotenv";
import os from "os";
import { dispatchRequest } from "./express_handlers.js";
import { registerSelf } from "./membership_dynamic.js";

dotenv.config();

/**
 * Main worker start function.
 * - lbBackendAddr defaults to env LB_BACKEND_ADDR or tcp://lb:7000
 */
export async function startWorker(
  lbBackendAddr = process.env.LB_BACKEND_ADDR || "tcp://lb:7000"
) {
  /**
   * ---------------------------------------------------------------------------
   * 1. Create DEALER socket (workers always connect → LB always binds)
   * ---------------------------------------------------------------------------
   */
  const worker = new zmq.Dealer();

  await worker.connect(lbBackendAddr);
  console.log("Worker connected to LB backend at", lbBackendAddr);

  /**
   * ---------------------------------------------------------------------------
   * 2. Identify ourselves to the LOAD BALANCER
   * ---------------------------------------------------------------------------
   * LB will not know this worker exists until it receives ANY message from it.
   *
   * We send a dummy HELLO packet so that LB remembers our DEALER identity.
   */
  try {
    await worker.send(JSON.stringify({ type: "HELLO" }));
  } catch (e) {
    console.error("Worker hello send failed:", e);
  }

  /**
   * ---------------------------------------------------------------------------
   * 3. Register this worker in the Dynamo membership file
   * ---------------------------------------------------------------------------
   *
   * This does NOT affect ZMQ routing. It allows:
   *   - Coordinator to build ring of nodes.
   *   - Hinted handoff / replication logic to know this worker’s RPC address.
   */
  const hostname = os.hostname();
  const rpcPort = process.env.RPC_PORT || 6000;
  const rpcAddr = `tcp://${hostname}:${rpcPort}`;

  try {
    registerSelf(hostname, rpcAddr);
    console.log("Registered self in seed file:", rpcAddr);
  } catch (err) {
    console.error("registerSelf error", err);
  }

  /**
   * ---------------------------------------------------------------------------
   * 4. Main receive loop (DEALER consumes frames sent from LB → ROUTER)
   * ---------------------------------------------------------------------------
   *
   * ZMQ message structure from LB:
   *   [ identityFrame, payloadFrame ]
   * but DEALER automatically strips identity → we receive only payload frames.
   *
   * However, ROUTER *may* still send multipart payloads, so we always use
   * the LAST frame as the actual JSON request.
   */
  for await (const frames of worker) {
    try {
      console.log("Worker received frames (count):", frames.length);

      // Extract payload (always last frame)
      const payloadFrame = frames[frames.length - 1];
      const text = payloadFrame.toString();

      console.log("Worker payload text:", text);

      /**
       * -----------------------------------------------------------------------
       * Parse JSON request from LB
       * -----------------------------------------------------------------------
       */
      let req;
      try {
        req = JSON.parse(text);
      } catch (e) {
        console.error("Invalid JSON received by worker:", text, e);

        // Respond so LB does not time out
        const fallback = {
          id: Date.now().toString(36),
          status: 400,
          body: { error: "invalid json" }
        };
        await worker.send(JSON.stringify(fallback));
        continue;
      }

      /**
       * Normalize body:
       * LB may send body as JSON string → parse it if necessary.
       */
      if (typeof req.body === "string") {
        try {
          req.body = req.body ? JSON.parse(req.body) : {};
        } catch {
          // Leave as raw string if not valid JSON
        }
      }

      /**
       * -----------------------------------------------------------------------
       * Execute application logic (your Express-like router)
       * -----------------------------------------------------------------------
       */
      let resp;
      try {
        resp = await dispatchRequest(req);
      } catch (handlerErr) {
        console.error("dispatchRequest threw:", handlerErr);
        resp = { status: 500, body: { error: "internal server error" } };
      }

      /**
       * Ensure response object format is valid.
       * LB requires: { id, status, body }
       */
      if (!resp || typeof resp !== "object") {
        resp = { status: 200, body: resp ?? {} };
      }

      // Attach correlation ID
      resp.id = req.id;

      // Default response formatting
      if (!("status" in resp)) resp.status = 200;
      if (!("body" in resp)) resp.body = resp.body ?? {};

      /**
       * -----------------------------------------------------------------------
       * Send response back to LB
       * -----------------------------------------------------------------------
       *
       * DEALER → ROUTER requires no identity frame.
       * ROUTER automatically tags this reply with the worker identity.
       */
      await worker.send(Buffer.from(JSON.stringify(resp)));

    } catch (err) {
      /**
       * -----------------------------------------------------------------------
       * SAFETY: If something catastrophic fails, ALWAYS send a fallback reply
       * otherwise LB will 504 and frontend breaks.
       * -----------------------------------------------------------------------
       */
      console.error("Worker dispatch error (outer):", err);

      try {
        const fallback = {
          id: Date.now().toString(36),
          status: 500,
          body: { error: "worker error" }
        };
        await worker.send(Buffer.from(JSON.stringify(fallback)));
      } catch (sendErr) {
        console.error("Failed to send fallback response", sendErr);
      }
    }
  }
}
