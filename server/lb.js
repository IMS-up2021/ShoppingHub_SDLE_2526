/**
 * =============================================================================
 *  LOAD BALANCANCER (LB) — HTTP → ZMQ ROUTER
 * =============================================================================
 *
 * Stateless HTTP → ZMQ router.
 * - Discovers workers dynamically via ROUTER identities
 * - Routes requests round-robin
 * - Removes workers automatically on failure
 *
 * =============================================================================
 */

import http from "http";
import zmq from "zeromq";
import dotenv from "dotenv";
dotenv.config();

/* -------------------------------------------------------------------------- */
/* CONFIG                                                                       */
/* -------------------------------------------------------------------------- */

const HTTP_PORT = Number(process.env.LB_HTTP_PORT || 8080);
const BACKEND_BIND = process.env.BACKEND_ADDR || "tcp://0.0.0.0:7000";

/* -------------------------------------------------------------------------- */
/* ZMQ ROUTER SOCKET                                                            */
/* -------------------------------------------------------------------------- */

const router = new zmq.Router();
await router.bind(BACKEND_BIND);
console.log("LB: ROUTER bound at", BACKEND_BIND);

/* -------------------------------------------------------------------------- */
/* STATE                                                                        */
/* -------------------------------------------------------------------------- */

const pending = new Map();      // requestId -> { res, timeout, workerHex }
const workers = [];             // array of worker identity hex strings
let rrIndex = 0;

/* -------------------------------------------------------------------------- */
/* HELPERS                                                                      */
/* -------------------------------------------------------------------------- */

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
}

function pickWorker() {
  if (workers.length === 0) return null;
  const worker = workers[rrIndex % workers.length];
  rrIndex++;
  return worker;
}

function removeWorker(workerHex, reason = "unknown") {
  const idx = workers.indexOf(workerHex);
  if (idx !== -1) {
    workers.splice(idx, 1);
    console.log(`LB: Worker removed (${reason}):`, workerHex);
  }
}

/* -------------------------------------------------------------------------- */
/* LISTEN FOR WORKER REPLIES                                                    */
/* -------------------------------------------------------------------------- */

(async () => {
  for await (const frames of router) {
    try {
      if (!frames || frames.length < 2) continue;

      const identity = frames[0];
      const payloadFrame = frames[frames.length - 1];
      const workerHex = identity.toString("hex");

      let reply;
      try {
        reply = JSON.parse(payloadFrame.toString());
      } catch {
        console.error("LB: Invalid worker reply");
        continue;
      }

      // Register worker if new
      if (!workers.includes(workerHex)) {
        workers.push(workerHex);
        console.log("LB: Worker connected:", workerHex);
      }

      const reqId = reply.id;
      if (!reqId || !pending.has(reqId)) continue;

      const { res, timeout } = pending.get(reqId);
      clearTimeout(timeout);
      pending.delete(reqId);

      setCors(res);
      res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.body ?? {}));

    } catch (err) {
      console.error("LB: Worker reply error:", err);
    }
  }
})();

/* -------------------------------------------------------------------------- */
/* HTTP SERVER                                                                  */
/* -------------------------------------------------------------------------- */

const server = http.createServer((req, res) => {
  setCors(res);

  if (req.method === "OPTIONS") {
    res.end();
    return;
  }

  const chunks = [];
  req.on("data", c => chunks.push(c));

  req.on("end", async () => {
    const raw = Buffer.concat(chunks).toString();
    let parsedBody = raw;

    if ((req.headers["content-type"] || "").includes("application/json") && raw) {
      try { parsedBody = JSON.parse(raw); } catch { }
    }

    const id = Math.random().toString(36).slice(2);

    const reqObj = {
      id,
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: parsedBody
    };

    const workerHex = pickWorker();
    if (!workerHex) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "No workers available" }));
      return;
    }

    const workerIdentity = Buffer.from(workerHex, "hex");

    console.log("LB →", workerHex, req.method, req.url);

    await router.send([
      workerIdentity,
      Buffer.alloc(0),
      Buffer.from(JSON.stringify(reqObj))
    ]);

    const timeout = setTimeout(() => {
      if (!pending.has(id)) return;

      pending.delete(id);
      removeWorker(workerHex, "timeout");

      setCors(res);
      res.writeHead(504, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Gateway Timeout" }));
    }, 10000);

    pending.set(id, { res, timeout, workerHex });
  });

  req.on("error", err => console.error("LB HTTP error:", err));
});

/* -------------------------------------------------------------------------- */
/* START SERVER                                                                 */
/* -------------------------------------------------------------------------- */

server.listen(HTTP_PORT, "0.0.0.0", () => {
  console.log(`LB: HTTP server running on port ${HTTP_PORT}`);
});
