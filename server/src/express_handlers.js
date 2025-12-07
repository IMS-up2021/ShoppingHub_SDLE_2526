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

    // Parse body
    let body = null;
    if (reqObj.body) {
      try { body = JSON.parse(reqObj.body); }
      catch { body = reqObj.body; }
    }

    // ------------------- AUTH PARSING -------------------
    let user = null;

    try {
      const auth = reqObj.headers?.authorization || reqObj.headers?.Authorization;
      if (auth?.startsWith("Bearer ")) {
        const token = auth.slice(7);
        user = jwt.verify(token, JWT_SECRET);
      }
    } catch (e) {
      console.log("JWT decode failed:", e.message);
    }

    reqObj.user = user;
    // -----------------------------------------------------

    /* ==========================================================
     *  REGISTER USER  (POST /api/register)
     * ========================================================== */
    if (method === "POST" && url === "/api/register") {
      const { username, email, password } = body || {};

      if (!username || !email || !password)
        return { status: 400, body: { error: "Missing fields" } };

      // Email already exists?
      const emailRows = await queryTable("users", { email });
      if (emailRows.length > 0)
        return { status: 400, body: { error: "Este email já está registado." } };

      // Username already exists?
      const usernameRows = await queryTable("users", { username });
      if (usernameRows.length > 0)
        return { status: 400, body: { error: "O nome de utilizador já existe." } };

      const id = uuidv4();
      const hashed = await bcrypt.hash(password, 10);

      const cols = {
        id,
        username,
        email,
        password: hashed,
        created_at: new Date().toISOString()
      };

      const wr = await putRow("users", "id", id, cols);
      if (!wr.ok)
        return { status: 500, body: { error: "user create failed" } };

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

      const rows = await queryTable("users", { email });
      if (!rows || rows.length === 0)
        return { status: 401, body: { error: "Credenciais inválidas." } };

      rows.sort((a, b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
      const user = rows[0];

      const match = await bcrypt.compare(password, user.password);
      if (!match)
        return { status: 401, body: { error: "Credenciais inválidas." } };

      const token = jwt.sign(
        { id: user.id, username: user.username, email: user.email },
        JWT_SECRET,
        { expiresIn: "7d" }
      );

      return { status: 200, body: { token } };
    }

    /* ==========================================================
     *  AUTHENTICATED USER (GET /api/me)
     * ========================================================== */
    if (method === "GET" && url === "/api/me") {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const rows = await queryTable("users", { id: reqObj.user.id });
      if (!rows.length)
        return { status: 404, body: { error: "not found" } };

      const user = rows[0];
      delete user.password;

      return { status: 200, body: user };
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
     *  GET LISTS FOR A USER (GET /api/lists?owner_id=xxx)
     * ========================================================== */
    if (method === "GET" && /^\/api\/lists(\?|$)/.test(url)) {
      const params = {};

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
     *  DELETE SHOPPING LIST (DELETE /api/lists/:id)
     * ========================================================== */
    const matchDeleteList = url.match(/^\/api\/lists\/([^/]+)\/?$/);
    if (method === "DELETE" && matchDeleteList) {
      const id = matchDeleteList[1];

      const lists = await queryTable("shopping_lists", { id });
      if (!lists.length)
        return { status: 404, body: { error: "Lista não encontrada." } };

      const list = lists[0];

      if (reqObj.user?.id !== list.owner_id)
        return { status: 403, body: { error: "Sem permissão." } };

      const wr = await deleteRow("shopping_lists", "id", id);
      if (!wr.ok)
        return { status: 500, body: { error: "delete failed" } };

      return { status: 200, body: { message: "Lista deletada com sucesso." } };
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
     *  UPDATE ITEM (PUT /api/items/:id)
     * ========================================================== */
    const matchUpdateItem = url.match(/^\/api\/items\/([^/]+)\/?$/);
    if (method === "PUT" && matchUpdateItem) {
      const id = matchUpdateItem[1];
      const { name, target_count } = body || {};

      const wr = await putRow("items", "id", id, { name, target_count });
      if (!wr.ok)
        return { status: 500, body: { error: "update failed" } };

      // Return updated item so frontend state stays valid
      const updatedRows = await queryTable("items", { id });
      return { status: 200, body: updatedRows[0] };
    }

    /* ==========================================================
     *  UPDATE ITEM OWNED COUNT (PATCH /api/items/:id/owned)
     * ========================================================== */
    const matchOwned = url.match(/^\/api\/items\/([^/]+)\/owned\/?$/);
    if (method === "PATCH" && matchOwned) {
      const id = matchOwned[1];
      const { owned_count } = body || {};

      const wr = await putRow("items", "id", id, { owned_count });
      if (!wr.ok)
        return { status: 500, body: { error: "update failed" } };

      return { status: 200, body: { ok: true } };
    }

    /* ==========================================================
     *  DELETE ITEM (DELETE /api/items/:id)
     * ========================================================== */
    const matchDeleteItem = url.match(/^\/api\/items\/([^/]+)\/?$/);
    if (method === "DELETE" && matchDeleteItem) {
      const id = matchDeleteItem[1];

      const wr = await deleteRow("items", "id", id);
      if (!wr.ok)
        return { status: 500, body: { error: "delete failed" } };

      return { status: 200, body: { message: "Item deletado com sucesso." } };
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
