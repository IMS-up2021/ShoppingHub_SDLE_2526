/**
 * ============================================================================
 * CONSISTENT HASHING RING (with Virtual Nodes)
 * ----------------------------------------------------------------------------
 * This module implements the core data placement system used in Dynamo-style
 * distributed databases. Its job is to deterministically map keys to nodes.
 *
 * WHY CONSISTENT HASHING?
 * ------------------------
 * When nodes join/leave a cluster, you do NOT want to reshuffle all data.
 * Consistent hashing ensures:
 *   - Minimal movement of keys when nodes change.
 *   - Even distribution of load using virtual nodes (vnodes).
 *   - Simple selection of N replicas in clockwise order on the ring.
 *
 * STRUCTURE:
 *   - The ring stores many virtual nodes per real node.
 *   - Each vnode is hashed and placed on a circular numeric space.
 *   - To find replicas for a key, we:
 *       1. Hash the key.
 *       2. Find the first vnode hash >= key hash.
 *       3. Walk clockwise, collecting unique nodes until N replicas found.
 *
 * Used directly by:
 *   - coordinator.js   (to choose replica nodes for PUT/GET/QUERY)
 *
 * ============================================================================
 */

import crypto from "crypto";

export default class Ring {
  /**
   * Create a ring with a given number of virtual nodes per physical node.
   * Default: 128 vnodes per node — this greatly smooths out data distribution.
   */
  constructor(vnodeCount = 128) {
    this.vnodeCount = vnodeCount;

    // Map: hash → nodeId (hash of vnode determines position in ring)
    this.nodes = new Map();

    // Sorted array of vnode hash positions (critical for binary search)
    this.sortedHashes = [];

    // Map: nodeId → metadata (e.g., ZMQ address, DB connection)
    this.meta = new Map();
  }

  /**
   * Hash any string into a numerical value using SHA-1.
   * We convert the first ~60 bits of the SHA1 hash into a number
   * because JS cannot reliably handle full 160-bit integers.
   */
  _hash(key) {
    const h = crypto.createHash("sha1").update(key).digest("hex");
    // take first 15 hex chars ≈ 60 bits → safe integer
    return parseInt(h.slice(0, 15), 16);
  }

  /**
   * Add a physical node to the ring.
   *
   * For each physical node, we create `vnodeCount` virtual nodes.
   * Each vnode is placed on the ring by hashing `"nodeId#i"`.
   */
  addNode(nodeId, meta = {}) {
    // Avoid adding duplicates
    if (this.meta.has(nodeId)) return;

    // Store metadata (RPC address, DB URL, etc.)
    this.meta.set(nodeId, meta);

    // Create multiple virtual nodes (vnodes)
    for (let i = 0; i < this.vnodeCount; i++) {
      const vnodeKey = `${nodeId}#${i}`;
      const h = this._hash(vnodeKey);

      this.nodes.set(h, nodeId);
      this.sortedHashes.push(h);
    }

    // Vnode hashes must always be sorted for binary-search-based lookup
    this.sortedHashes.sort((a, b) => a - b);
  }

  /**
   * Given a key and replica count N:
   *   1. Hash the key.
   *   2. Find the vnode whose hash is >= key hash (first clockwise vnode).
   *   3. Walk clockwise collecting *unique* nodes until N replicas are found.
   *
   * Returns: [{ id, ...meta }]
   */
  getNodesForKey(key, N = 3) {
    if (this.sortedHashes.length === 0) return [];

    const keyHash = this._hash(key);

    // Step 1: find the first vnode >= keyHash (wraps around)
    let idx = this._firstGE(keyHash);

    const result = [];
    const seen = new Set();

    /**
     * Step 2: Walk clockwise on ring collecting nodes.
     * We stop once we have N unique physical nodes.
     * Safety check prevents infinite loops if meta is incomplete.
     */
    while (result.length < N && seen.size < this.meta.size) {
      const vnodeHash = this.sortedHashes[idx % this.sortedHashes.length];
      const nodeId = this.nodes.get(vnodeHash);

      if (!seen.has(nodeId)) {
        seen.add(nodeId);

        // Metadata stored in meta during addNode()
        const nodeMeta = this.meta.get(nodeId) || {};

        result.push({
          id: nodeId,
          ...nodeMeta
        });
      }

      idx++;
    }

    return result;
  }

  /**
   * Binary search to find the *first* vnode hash ≥ given hash.
   * If none exists, wrap around and return index 0.
   */
  _firstGE(h) {
    let lo = 0;
    let hi = this.sortedHashes.length;

    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.sortedHashes[mid] >= h) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }

    // Wrap around to 0 if we reached the end
    return lo % this.sortedHashes.length;
  }
}
