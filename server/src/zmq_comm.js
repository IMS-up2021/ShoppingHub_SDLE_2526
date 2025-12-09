/**
 * =============================================================================
 *  ZMQ RPC CLIENT — sendRpc()
 * =============================================================================
 *
 * This helper sends one RPC message to a remote ZeroMQ REPLY socket
 * (storage node) and waits for exactly one response.
 *
 * It uses a *temporary REQ socket* for each call so that:
 *   - There is no long-term socket state to maintain.
 *   - It avoids REQ/REP deadlock issues when mixing multiple calls.
 *
 * The socket is always closed, even on timeout or error, ensuring safety.
 *
 * =============================================================================
 */

import zmq from "zeromq";
import { markNodeAsDead } from "./membership_dynamic.js";
/**
 * sendRpc(remoteAddress, msg, timeoutMs = 5000)
 * -----------------------------------------------------------------------------
 * Sends a JSON message to a remote ZMQ REPLY socket.
 *
 * Arguments:
 *   - remoteAddress: e.g. "tcp://worker1:6000"
 *   - msg: JSON-serializable payload
 *   - timeoutMs: how long to wait before giving up
 *
 * Returns:
 *   - Parsed JSON reply from storage node
 *   - Throws on timeout or malformed response
 */
export async function sendRpc(remoteAddress, msg, timeoutMs = 5000) {
  // REQ sockets enforce strict (send → recv) ordering.
  const sock = new zmq.Request();

  // Connect to the target's storage RPC port.
  await sock.connect(remoteAddress);

  try {
    /**
     * -------------------------------------------------------------------------
     * 1. SEND MESSAGE
     * -------------------------------------------------------------------------
     */
    await sock.send(JSON.stringify(msg));

    /**
     * -------------------------------------------------------------------------
     * 2. WAIT FOR REPLY (with timeout)
     * -------------------------------------------------------------------------
     *
     * We use Promise.race() so that:
     *   - If the peer doesn't respond → timeout
     *   - If reply arrives → parse JSON and return it
     */
    const receivePromise = (async () => {
      const [buf] = await sock.receive();   // REQ guarantees exactly 1 frame
      return JSON.parse(buf.toString());
    })();

    const result = await Promise.race([
      receivePromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("rpc timeout")), timeoutMs)
      )
    ]);

    return result;
  }

  /**
   * ---------------------------------------------------------------------------
   * 3. ALWAYS CLEAN UP SOCKET
   * ---------------------------------------------------------------------------
   *
   * Very important:
   *   REQ/REP sockets can deadlock if not closed properly.
   *   ZMQ keeps implicit state about ongoing request cycles.
   *
   * By closing after each use, we ensure:
   *   - No stale sockets
   *   - No pending request problems
   *   - No resource leaks
   */
  finally {
    try {
      await sock.disconnect(remoteAddress);
      markNodeAsDead(zmqAddress);
    } catch (e) {
      // Safe to ignore
    }

    try {
      sock.close();
    } catch (e) {
      // Also safe to ignore
    }
  }
}
