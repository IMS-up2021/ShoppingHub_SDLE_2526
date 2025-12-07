/**
 * =============================================================================
 *  LOAD BALANCER (LB) — HTTP → ZMQ ROUTER
 * =============================================================================
 *
 * This component exposes a public HTTP interface for your entire distributed
 * system. It does NOT execute requests — it simply:
 *
 *   1. Accepts HTTP requests.
 *   2. Wraps them into an RPC envelope (reqObj).
 *   3. Sends them to a worker over a ROUTER → DEALER ZMQ channel.
 *   4. Waits for the response and returns it to the HTTP client.
 *
 * Workers are discovered dynamically from the ROUTER socket:
 *   - When a worker connects and sends anything, ROUTER records its identity.
 *   - The LB stores identities as hex strings.
 *
 * Routing is round-robin across all connected workers.
 *
 * =============================================================================
 */

import http from "http";
import zmq from "zeromq";
import dotenv from "dotenv";
dotenv.config();

const HTTP_PORT = Number(process.env.LB_HTTP_PORT || 8080);
const BACKEND_BIND = process.env.BACKEND_ADDR || "tcp://0.0.0.0:7000";

/**
 * -----------------------------------------------------------------------------
 * 1. ZMQ ROUTER SOCKET
 * -----------------------------------------------------------------------------
 * The ROUTER socket lets us:
 *   - Identify each connected worker uniquely.
 *   - Send messages to specific workers using identity frames.
 *   - Receive arbitrary structured multipart messages.
 */
const router = new zmq.Router();
await router.bind(BACKEND_BIND);
console.log("LB: ROUTER bound at", BACKEND_BIND);

/**
 * -----------------------------------------------------------------------------
 * 2. TRACK ACTIVE WORKERS + PENDING HTTP RESPONSES
 * -----------------------------------------------------------------------------
 *
 * pending: maps "requestId" → { res, timeout }
 *   - Allows the LB to match ZMQ replies with HTTP clients.
 *
 * workers: array of worker identities (hex strings)
 *   - Used for round-robin scheduling.
 */
const pending = new Map();
const workers = [];
let rrIndex = 0;

/** Helper to apply CORS headers */
function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
}

/**
 * =============================================================================
 * 3. LISTEN FOR REPLIES FROM WORKERS
 * =============================================================================
 *
 * ROUTER receives frames in this shape:
 *
 *   [ identityFrame, emptyFrame?, payloadFrame ]
 *
 * Workers send only the payload, but ROUTER prepends the worker identity.
 *
 * identityFrame = worker identity buffer (must be used to route back)
 * payloadFrame  = JSON reply with fields: { id, status, body }
 */
(async () => {
  for await (const frames of router) {
    try {
      if (!frames || frames.length === 0) continue;

      const identity = frames[0];                    // worker identity frame
      const payloadFrame = frames[frames.length - 1];
      const text = payloadFrame.toString();

      let reply;
      try {
        reply = JSON.parse(text);
      } catch (e) {
        console.error("LB: failed to parse worker reply:", text, e);
        continue;
      }

      const id = reply.id; // HTTP request ID used for correlation

      /**
       * Register new workers dynamically.
       * identity is a Buffer → convert to hex string for storage.
       */
      const idStr = identity.toString("hex");
      if (!workers.includes(idStr)) {
        workers.push(idStr);
        console.log("LB: Worker connected:", idStr);
      }

      // No matching pending HTTP request → nothing to do.
      if (!id || !pending.has(id)) continue;

      // Retrieve pending HTTP response object.
      const { res, timeout } = pending.get(id);

      // Stop the timeout timer
      clearTimeout(timeout);
      pending.delete(id);

      // Respond back to HTTP client
      setCors(res);
      res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body ?? {}));

    } catch (err) {
      console.error("LB worker reply error:", err);
    }
  }
})();

/**
 * -----------------------------------------------------------------------------
 * Round-robin worker selection
 * -----------------------------------------------------------------------------
 * Returns the identity (hex string) of the next available worker.
 */
function pickWorker() {
  if (workers.length === 0) return null;
  const worker = workers[rrIndex % workers.length];
  rrIndex++;
  return worker;
}

/**
 * =============================================================================
 * 4. HTTP SERVER — FRONT-END ENTRY POINT
 * =============================================================================
 *
 * All HTTP requests are transformed into RPC objects and forwarded to workers.
 * The LB never actually processes application logic.
 */
const server = http.createServer(async (req, res) => {
  setCors(res);

  if (req.method === "OPTIONS") return res.end(); // CORS preflight

  try {
    const chunks = [];

    // Collect request body
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks).toString();

      /**
       * Attempt to parse JSON. If invalid, keep it as raw text.
       */
      let parsedBody = raw;
      const ct = (req.headers["content-type"] || "").toLowerCase();
      if (ct.includes("application/json") && raw) {
        try { parsedBody = JSON.parse(raw); }
        catch { parsedBody = raw; }
      }

      /**
       * Each HTTP request gets a unique id.
       * Workers MUST echo this id back for routing the response.
       */
      const id = Math.random().toString(36).slice(2);

      const reqObj = {
        id,
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: parsedBody,
      };

      /**
       * Select worker for this request.
       * If no worker available → 503 Service Unavailable.
       */
      const workerHex = pickWorker();
      if (!workerHex) {
        res.writeHead(503, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "No workers available" }));
      }

      // Convert stored hex identity back to Buffer for ZMQ routing frame
      const workerIdentity = Buffer.from(workerHex, "hex");

      console.log("LB Send -> worker:", workerHex, reqObj.url);

      /**
       * IMPORTANT:
       * ROUTER → DEALER messages must have at least:
       *
       *    [ workerIdFrame, emptyFrame, payloadFrame ]
       *
       * The empty frame acts as a delimiter between routing and content.
       */
      await router.send([
        workerIdentity,
        Buffer.alloc(0), // delimiter frame
        Buffer.from(JSON.stringify(reqObj)),
      ]);

      /**
       * Timeout fallback:
       * If a worker never responds → return HTTP 504 to client.
       */
      const timeout = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          setCors(res);
          res.writeHead(504, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Gateway Timeout" }));
        }
      }, 10000);

      // Register this HTTP response as awaiting worker reply
      pending.set(id, { res, timeout });
    });

    req.on("error", (e) => console.error("LB http req error:", e));

  } catch (err) {
    console.error("LB HTTP error:", err);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "internal lb error" }));
  }
});

/**
 * Start public HTTP server
 */
server.listen(HTTP_PORT, "0.0.0.0", () => {
  console.log(`LB: HTTP Load Balancer running on port ${HTTP_PORT}`);
});
