/**
 * ============================================================================
 * DYNAMIC MEMBERSHIP SYSTEM (Seed File Based)
 * ----------------------------------------------------------------------------
 * Dynamo-style systems require each node to know the set of all active nodes
 * so that:
 *   - the consistent hashing ring can be constructed,
 *   - writes can be replicated,
 *   - reads can be quorum-validated.
 *
 * In this simplified implementation, cluster membership is stored in a shared
 * JSON file (`nodes.json`), mounted inside all worker containers through a
 * Docker volume ("shared-data").
 *
 * Each worker registers itself at startup by appending an entry such as:
 *     { id: "hostname123", zmq: "tcp://hostname123:6000" }
 *
 * Every worker then reads this file to know which peers exist in the cluster.
 *
 * ============================================================================
 */

import fs from "fs";
import os from "os";
import path from "path";

// Path to membership file (shared across workers via Docker volume)
const SEED_FILE = process.env.SEED_FILE || "/shared/nodes.json";

/**
 * ============================================================================
 * registerSelf(hostname, rpcAddr)
 * ----------------------------------------------------------------------------
 * Adds the current worker node to the cluster membership file.
 *
 * Steps:
 *   1. Construct this node's entry:
 *        - id: a unique identifier (usually container hostname)
 *        - zmq: the ZMQ endpoint this worker uses to receive RPCs
 *
 *   2. Ensure directory exists
 *   3. If membership file doesn't exist → create it with only this node
 *   4. Otherwise → load list, append self if not present
 *
 * Returns:
 *   Updated array of all known nodes
 * ============================================================================
 */
export function registerSelf(hostname = os.hostname(), rpcAddr = null) {
  try {
    // Node identity information written to seed file
    const entry = {
      id: hostname,
      zmq: rpcAddr || `tcp://${hostname}:${process.env.RPC_PORT || 6000}`
    };

    const dir = path.dirname(SEED_FILE);

    // Ensure directory exists (Docker shared volume is mounted here)
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // First node to start → writes initial seed file
    if (!fs.existsSync(SEED_FILE)) {
      fs.writeFileSync(SEED_FILE, JSON.stringify([entry], null, 2));
      return [entry];
    }

    // Load current membership list
    const raw = fs.readFileSync(SEED_FILE);
    const arr = JSON.parse(raw);

    // If this node isn't already listed, append it
    const exists = arr.find(e => e.id === entry.id);
    if (!exists) {
      arr.push(entry);
      fs.writeFileSync(SEED_FILE, JSON.stringify(arr, null, 2));
    }

    return arr;

  } catch (err) {
    console.error("registerSelf error", err);
    return [];
  }
}

/**
 * ============================================================================
 * getMembers()
 * ----------------------------------------------------------------------------
 * Reads and returns the cluster membership list from the shared JSON file.
 *
 * Used by:
 *   - coordinator.js to build the consistent hashing ring
 *   - any component that needs to know which nodes exist
 *
 * Returns:
 *   Array of nodes: [{ id, zmq }]
 * ============================================================================
 */
export function getMembers() {
  try {
    if (!fs.existsSync(SEED_FILE)) return [];
    const raw = fs.readFileSync(SEED_FILE);
    return JSON.parse(raw);
  } catch (err) {
    console.error("getMembers error", err);
    return [];
  }
}
