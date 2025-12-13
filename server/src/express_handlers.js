import bcrypt from "bcryptjs";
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
     *  CREATE ITEM  (POST /api/items) Unused
     * ========================================================== */
    if (method === "POST" && url === "/api/items") {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const { list_id, name, target_count } = body || {};

      if (!list_id || !name)
        return { status: 400, body: { error: "Missing fields" } };

      const id = uuidv4();
      const now = Date.now();

      const cols = {
        id,
        list_id,
        name,
        name_ts: now,
        target_count: target_count || 1,
        target_count_ts: now,
        owned_p: {},
        owned_n: {},
        deleted: 0,
        updated_at: now
      };

      const wr = await putRow("items", "id", id, cols);

      if (!wr.ok)
        return { status: 500, body: { error: "create item failed" } };

      return { status: 200, body: cols };
    }

    /* ==========================================================
     *  UPDATE ITEM (PUT /api/items/:id) (assume the "merge" is done client-side)
     * ========================================================== */
    const matchUpdateItem = url.match(/^\/api\/items\/([^/]+)\/?$/);
    if (method === "PUT" && matchUpdateItem) {
      const id = matchUpdateItem[1];
      const { name, name_ts, target_count, target_count_ts, deleted } = body || {};

      const wr = await putRow("items", "id", id, { name, name_ts, target_count, target_count_ts, deleted });
      if (!wr.ok)
        return { status: 500, body: { error: "update failed" } };

      // Return updated item so frontend state stays valid
      const updatedRows = await queryTable("items", { id });
      return { status: 200, body: updatedRows[0] };
    }

    /* ==========================================================
     *  UPDATE ITEM OWNED COUNT (PATCH /api/items/:id/owned) (assume the "merge" is done client-side)
     * ========================================================== */
    const matchOwned = url.match(/^\/api\/items\/([^/]+)\/owned\/?$/);
    if (method === "PATCH" && matchOwned) {
      const id = matchOwned[1];
      const { owned_p, owned_n } = body || {};

      const wr = await putRow("items", "id", id, { owned_p, owned_n });
      if (!wr.ok)
        return { status: 500, body: { error: "update failed" } };

      return { status: 200, body: { ok: true } };
    }

    /* ==========================================================
     *  DELETE ITEM (DELETE /api/items/:id) Unused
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
     *  UPSERT SHOPPING LIST (POST /api/lists/upsert)
     * ========================================================== */
    if (method === "POST" && url === "/api/lists/upsert") {
      const { id, name, owner_id, updated_at } = body || {};

      const ownerId = owner_id || reqObj.user?.id;

      const cols = {
        id,
        name: name || "Untitled",
        owner_id: ownerId,
        updated_at: updated_at || Date.now()
      };

      const wr = await putRow("shopping_lists", "id", id, cols);
      if (!wr.ok)
        return { status: 500, body: { error: "upsert list failed" } };

      return { status: 200, body: cols };
    }

    /* ==========================================================
     *  UPSERT ITEM (POST /api/items/upsert)
     * ========================================================== */
    if (method === "POST" && url === "/api/items/upsert") {
      console.log("Upsert item request body:", body);
      const { id, list_id, name, name_ts, target_count, target_count_ts, owned_p, owned_n, deleted } = body || {};

      const json_owned_p = typeof owned_p === 'string' ? JSON.parse(owned_p || '{}') : (owned_p || {});
      const json_owned_n = typeof owned_n === 'string' ? JSON.parse(owned_n || '{}') : (owned_n || {});
      console.log("Upsert item body:", body);
      const cols = {
        id,
        list_id,
        name,
        name_ts: name_ts || Date.now(),
        target_count: target_count || 1,
        target_count_ts: target_count_ts || Date.now(),
        owned_p: json_owned_p,
        owned_n: json_owned_n,
        deleted: deleted || 0
      };
      console.log("Upsert item cols:", cols);

      const wr = await putRow("items", "id", id, cols);
      if (!wr.ok) {
        console.log("PUTROW ERROR:", wr);
        return { status: 500, body: { error: "upsert item failed" } };
      }


      return { status: 200, body: cols };
    }

    /* ==========================================================
     *  GET USER'S LISTS (GET /api/lists?owner_id=xxx OR all for user)
     * ========================================================== */
    if (method === "GET" && url.startsWith("/api/lists") && !url.includes("/items") && !url.includes("/shared") && !url.includes("/upsert")) {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const rows = await queryTable("shopping_lists", {
        owner_id: reqObj.user.id
      });

      return { status: 200, body: rows };
    }

    /* ==========================================================
     *  GET LISTS SHARED WITH USER (GET /api/lists/shared)
     * ========================================================== */
    if (method === "GET" && url === "/api/lists/shared") {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const rows = await queryTable("list_users", { user_id: reqObj.user.id });

      if (!rows || rows.length === 0)
        return { status: 200, body: [] };

      const listIds = rows.map(r => r.list_id);
      const sharedLists = [];

      for (const listId of listIds) {
        const lists = await queryTable("shopping_lists", { id: listId });
        if (lists && lists.length > 0) {
          sharedLists.push(lists[0]);
        }
      }

      return { status: 200, body: sharedLists };
    }

    /* ==========================================================
     *  JOIN SHARED LIST (POST /api/shared/:id)
     * ========================================================== */
    const matchJoinList = url.match(/^\/api\/shared\/([^/]+)\/?$/);
    if (method === "POST" && matchJoinList && !url.includes("/users")) {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const id = matchJoinList[1];

      const lists = await queryTable("shopping_lists", { id });
      if (!lists || lists.length === 0)
        return { status: 404, body: { error: "Lista não encontrada." } };

      const list = lists[0];

      if (list.owner_id === reqObj.user.id)
        return { status: 400, body: { error: "Não pode juntar-se à sua própria lista." } };

      const compositeKey = `${id}:${reqObj.user.id}`;
      const existing = await queryTable("list_users", { id: compositeKey });

      if (existing && existing.length > 0)
        return { status: 400, body: { error: "Já faz parte desta lista." } };

      const wr = await putRow("list_users", "id", compositeKey, {
        id: compositeKey,
        list_id: id,
        user_id: reqObj.user.id,
        updated_at: Date.now()
      });

      if (!wr.ok)
        return { status: 500, body: { error: "failed to join list" } };

      return { status: 200, body: { message: "Juntou-se à lista com sucesso." } };
    }

    /* ==========================================================
     *  GET USERS WITH ACCESS TO LIST (GET /api/shared/:id/users)
     * ========================================================== */
    const matchListUsers = url.match(/^\/api\/shared\/([^/]+)\/users\/?$/);
    if (method === "GET" && matchListUsers) {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const id = matchListUsers[1];

      const lists = await queryTable("shopping_lists", { id });
      if (!lists || lists.length === 0)
        return { status: 404, body: { error: "Lista não encontrada." } };

      const list = lists[0];

      if (list.owner_id !== reqObj.user.id)
        return { status: 403, body: { error: "Sem permissão para visualizar utilizadores desta lista." } };

      const rows = await queryTable("list_users", { list_id: id });

      if (!rows || rows.length === 0)
        return { status: 200, body: [] };

      const users = [];
      for (const row of rows) {
        const userRows = await queryTable("users", { id: row.user_id });
        if (userRows && userRows.length > 0) {
          const user = userRows[0];
          users.push({ id: user.id, username: user.username });
        }
      }

      return { status: 200, body: users };
    }

    /* ==========================================================
     *  REMOVE USER FROM LIST (DELETE /api/shared/:id/users/:userId)
     * ========================================================== */
    const matchRemoveUser = url.match(/^\/api\/shared\/([^/]+)\/users\/([^/]+)\/?$/);
    if (method === "DELETE" && matchRemoveUser) {
      if (!reqObj.user)
        return { status: 401, body: { error: "unauthorized" } };

      const [, listId, userId] = matchRemoveUser;
      const isSelf = reqObj.user.id === userId;

      if (!isSelf) {
        const lists = await queryTable("shopping_lists", { id: listId });
        if (!lists || lists.length === 0)
          return { status: 404, body: { error: "Lista não encontrada." } };

        const list = lists[0];
        if (list.owner_id !== reqObj.user.id)
          return { status: 403, body: { error: "Sem permissão para remover utilizadores desta lista." } };
      }

      const existing = await queryTable("list_users", {
        list_id: listId,
        user_id: userId
      });

      if (!existing || existing.length === 0)
        return { status: 404, body: { error: "Utilizador não encontrado na lista." } };

      // Use composite key for deletion
      const compositeKey = `${listId}:${userId}`;
      const wr = await deleteRow("list_users", "id", compositeKey);

      return { status: 200, body: { message: isSelf ? "Saiu da lista." : "Utilizador removido da lista." } };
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

