/**
 * =============================================================================
 *  ZMQ RPC CLIENT — sendRpc()
 * =============================================================================
 *
 * Stateless RPC helper.
 * - Sends one message
 * - Waits for one reply
 * - Throws on timeout or protocol error
 *
 * =============================================================================
 */

import zmq from "zeromq";

/**
 * sendRpc(remoteAddress, msg, timeoutMs = 5000)
 *
 * @param {string} remoteAddress  tcp://host:port
 * @param {object} msg            JSON-serializable payload
 * @param {number} timeoutMs
 *
 * @returns {object} parsed JSON reply
 * @throws Error on timeout or socket failure
 */
export async function sendRpc(remoteAddress, msg, timeoutMs = 5000) {
  const sock = new zmq.Request();

  try {
    await sock.connect(remoteAddress);

    // Send request
    await sock.send(JSON.stringify(msg));

    // Wait for reply or timeout
    const receivePromise = (async () => {
      const [buf] = await sock.receive();
      return JSON.parse(buf.toString());
    })();

    return await Promise.race([
      receivePromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("rpc timeout")), timeoutMs)
      )
    ]);

  } finally {
    // Always clean up
    try { sock.close(); } catch { }
  }
}
