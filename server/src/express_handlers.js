import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { putRow, getRow, queryTable, deleteRow } from "./coordinator.js";
import { v4 as uuidv4 } from "uuid";
import dotenv from "dotenv";
dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey";

/**
 * =======================================================================
 * dispatchRequest(reqObj)
 * -----------------------------------------------------------------------
 * This is the *application-level router* for the distributed backend.
 *
 * The load balancer forwards HTTP requests to workers via ZeroMQ.
 * Workers call this function to:
 *   - Parse routes
 *   - Validate input
 *   - Perform Dynamo-style reads/writes through coordinator.js
 *   - Return a standardized response object to LB
 *
 * Important:
 *  - No Express.js is used (workers are pure ZMQ endpoints)
 *  - All responses must use: { status, body }
 * =======================================================================
 */
export async function dispatchRequest(reqObj) {
  try {
    const method = reqObj.method;
    const url = reqObj.url;

    /**
     * Body comes from LB as a raw string.
     * Try JSON.parse, otherwise treat as plain text.
     */
    let body = null;
    if (reqObj.body) {
      try { body = JSON.parse(reqObj.body); }
      catch { body = reqObj.body; }
    }

    /* ==========================================================
     *  REGISTER USER  (POST /api/register)
     * ========================================================== */
    if (method === "POST" && url === "/api/register") {
      const { username, email, password } = body || {};

      // Required field validation
      if (!username || !email || !password)
        return { status: 400, body: { error: "Missing fields" } };

      const id = uuidv4();
      const hashed = await bcrypt.hash(password, 10);

      // Row to store in Dynamo cluster
      const cols = {
        id,
        username,
        email,
        password: hashed,
        created_at: new Date().toISOString()
      };

      // Write via Dynamo PUT
      const wr = await putRow("users", "id", id, cols);
      if (!wr.ok)
        return { status: 500, body: { error: "user create failed" } };

      // Create a JWT token for client auto-login
      const token = jwt.sign({ id, username, email }, JWT_SECRET, {
        expiresIn: "7d"
      });

      return { status: 200, body: { token } };
    }

    /* ==========================================================
     *  LOGIN  (POST /api/login)
     * ========================================================== */
    if (method === "POST" && url === "/api/login") {
      const { email, password } = body || {};

      if (!email || !password)
        return { status: 400, body: { error: "Missing fields" } };

      // Read user(s) by email using Dynamo QUERY
      const rows = await queryTable("users", { email });
      if (!rows || rows.length === 0)
        return { status: 401, body: { error: "invalid credentials" } };

      // Choose newest version (Dynamo read repair model)
      rows.sort((a, b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
      const user = rows[0];

      // Verify password
      const match = await bcrypt.compare(password, user.password);
      if (!match)
        return { status: 401, body: { error: "invalid credentials" } };

      const token = jwt.sign(
        { id: user.id, username: user.username, email: user.email },
        JWT_SECRET,
        { expiresIn: "7d" }
      );

      return { status: 200, body: { token } };
    }

    /* ==========================================================
     *  CREATE SHOPPING LIST  (POST /api/lists)
     * ========================================================== */
    if (method === "POST" && url === "/api/lists") {
      const { name, owner_id } = body || {};

      const id = uuidv4();
      const cols = {
        id,
        name: name || "Untitled",
        owner_id,
        created_at: new Date().toISOString()
      };

      const wr = await putRow("shopping_lists", "id", id, cols);
      if (!wr.ok)
        return { status: 500, body: { error: "create list failed" } };

      return { status: 200, body: cols };
    }

    /* ==========================================================
     *  GET LISTS FOR A USER  (GET /api/lists?owner_id=xxx)
     * ========================================================== */
    if (method === "GET" && /^\/api\/lists(\?|$)/.test(url)) {
      const params = {};

      // Parse ?owner_id=...
      if (url.includes("?")) {
        const query = url.split("?")[1];
        for (const p of query.split("&")) {
          const [k, v] = p.split("=");
          params[k] = decodeURIComponent(v);
        }
      }

      if (!params.owner_id)
        return { status: 400, body: { error: "owner_id required" } };

      const rows = await queryTable("shopping_lists", {
        owner_id: params.owner_id
      });

      return { status: 200, body: rows };
    }

    /* ==========================================================
     *  GET ITEMS FOR A LIST  (GET /api/lists/:id/items)
     * ========================================================== */
    const matchListItems = url.match(/^\/api\/lists\/([^/]+)\/items\/?$/);
    if (method === "GET" && matchListItems) {
      const listId = matchListItems[1];

      const rows = await queryTable("items", { list_id: listId });
      return { status: 200, body: rows };
    }

    /* ==========================================================
     *  CREATE ITEM  (POST /api/items)
     * ========================================================== */
    if (method === "POST" && url === "/api/items") {
      const { list_id, name, target_count } = body || {};

      const id = uuidv4();
      const cols = {
        id,
        list_id,
        name,
        target_count: target_count || 1,
        owned_count: 0,
        created_at: new Date().toISOString()
      };

      const wr = await putRow("items", "id", id, cols);
      if (!wr.ok)
        return { status: 500, body: { error: "create item failed" } };

      return { status: 200, body: cols };
    }

    /* ==========================================================
     *  UPDATE ITEM OWNED COUNT  (POST /api/items/:id/update_owned)
     * ========================================================== */
    const matchUpdate = url.match(/^\/api\/items\/([^/]+)\/update_owned\/?$/);
    if (method === "POST" && matchUpdate) {
      const id = matchUpdate[1];
      const { owned_count } = body || {};

      const cols = { owned_count };

      const wr = await putRow("items", "id", id, cols);
      if (!wr.ok)
        return { status: 500, body: { error: "update failed" } };

      return { status: 200, body: { ok: true } };
    }

    /* ==========================================================
     *  DELETE ITEM  (DELETE /api/items/:id)
     * ========================================================== */
    const matchDelete = url.match(/^\/api\/items\/([^/]+)\/?$/);
    if (method === "DELETE" && matchDelete) {
      const id = matchDelete[1];

      const wr = await deleteRow("items", "id", id);
      if (!wr.ok)
        return { status: 500, body: { error: "delete failed" } };

      return { status: 200, body: { ok: true } };
    }

    /* ==========================================================
     *  FALLBACK: 404 NOT FOUND
     * ========================================================== */
    return { status: 404, body: { error: "not found" } };

  } catch (err) {
    console.error("dispatchRequest error", err);
    return { status: 500, body: { error: "internal error" } };
  }
}
