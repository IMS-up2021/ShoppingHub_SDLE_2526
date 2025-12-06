import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { pool } from "./database/db.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { authMiddleware } from "./middleware/authMiddleware.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey";

/* ------------------------------------------
   ROOT
------------------------------------------- */
app.get("/", (req, res) => {
    res.send("ShoppingHub Backend Running!");
});

/* ------------------------------------------
   AUTH (REGISTER / LOGIN)
------------------------------------------- */

// REGISTER + AUTO LOGIN
app.post("/api/register", async (req, res) => {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({ error: "Todos os campos são obrigatórios." });
    }

    try {
        const emailCheck = await pool.query(
            "SELECT * FROM users WHERE email = $1",
            [email]
        );
        if (emailCheck.rows.length > 0) {
            return res.status(400).json({ error: "Este email já está registado." });
        }

        const usernameCheck = await pool.query(
            "SELECT * FROM users WHERE username = $1",
            [username]
        );
        if (usernameCheck.rows.length > 0) {
            return res.status(400).json({ error: "O nome de utilizador já existe." });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = await pool.query(
            "INSERT INTO users (username, email, password) VALUES ($1, $2, $3) RETURNING id, username, email",
            [username, email, hashedPassword]
        );

        const user = newUser.rows[0];

        // Auto-login → generate token
        const token = jwt.sign(
            { id: user.id, username: user.username, email: user.email },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        return res.json({ token });

    } catch (err) {
        console.error("Register error:", err);
        res.status(500).json({ error: "Erro interno no servidor." });
    }
});

// LOGIN
app.post("/api/login", async (req, res) => {
    const { email, password } = req.body;

    try {
        const result = await pool.query(
            "SELECT * FROM users WHERE email = $1",
            [email]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({ error: "Credenciais inválidas." });
        }

        const user = result.rows[0];
        const match = await bcrypt.compare(password, user.password);

        if (!match) {
            return res.status(401).json({ error: "Credenciais inválidas." });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username, email: user.email },
            JWT_SECRET,
            { expiresIn: "7d" }
        );

        res.json({ token });

    } catch (err) {
        console.error("Login error:", err);
        res.status(500).json({ error: "Erro ao efetuar login." });
    }
});

/* ------------------------------------------
   AUTHENTICATED USER
------------------------------------------- */

app.get("/api/me", authMiddleware, async (req, res) => {
    try {
        const { rows } = await pool.query(
            "SELECT id, username, email, created_at FROM users WHERE id = $1",
            [req.user.id]
        );
        res.json(rows[0]);
    } catch (err) {
        console.error("Me route error:", err);
        res.status(500).json({ error: "Erro ao obter utilizador." });
    }
});

/* ------------------------------------------
   LISTS
------------------------------------------- */

app.get("/api/lists", authMiddleware, async (req, res) => {
    try {
        const { rows } = await pool.query(
            "SELECT * FROM shopping_lists WHERE owner_id = $1",
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error("Get lists error:", err);
        res.status(500).json({ error: "Erro ao obter listas." });
    }
});

// Lists shared with the authenticated user via list_users
app.get("/api/lists/shared", authMiddleware, async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT sl.*
             FROM shopping_lists sl
             INNER JOIN list_users lu ON lu.list_id = sl.id
             WHERE lu.user_id = $1`,
            [req.user.id]
        );
        res.json(rows);
    } catch (err) {
        console.error("Get shared lists error:", err);
        res.status(500).json({ error: "Erro ao obter listas partilhadas." });
    }
});

app.post("/api/lists", authMiddleware, async (req, res) => {
    const { name } = req.body;

    try {
        const { rows } = await pool.query(
            `INSERT INTO shopping_lists (name, owner_id)
             VALUES ($1, $2)
             RETURNING *`,
            [name, req.user.id]
        );

        res.json(rows[0]);

    } catch (err) {
        console.error("Create list error:", err);
        res.status(500).json({ error: "Erro ao criar lista." });
    }
});

app.delete("/api/lists/:id", authMiddleware, async (req, res) => {
  const { id } = req.params;

  try {
    // We do NOT need to delete items manually.
    // The database "ON DELETE CASCADE" handles it automatically.
    
    const { rowCount } = await pool.query(
      "DELETE FROM shopping_lists WHERE id = $1 AND owner_id = $2",
      [id, req.user.id]
    );

    if (rowCount === 0) {
      return res.status(404).json({ error: "Lista não encontrada ou sem permissão." });
    }

    res.json({ message: "Lista deletada com sucesso." });
  } catch (err) {
    console.error("Delete list error:", err);
    res.status(500).json({ error: "Erro ao deletar lista." });
  }
});

/* ------------------------------------------
   ITEMS
------------------------------------------- */

app.get("/api/lists/:id/items", authMiddleware, async (req, res) => {
    const { id } = req.params;

    try {
        const { rows } = await pool.query(
            "SELECT * FROM items WHERE list_id = $1",
            [id]
        );
        res.json(rows);
    } catch (err) {
        console.error("Get items error:", err);
        res.status(500).json({ error: "Erro ao obter itens." });
    }
});

app.post("/api/items", authMiddleware, async (req, res) => {
    const { list_id, name, target_count } = req.body;

    try {
        const { rows } = await pool.query(
            `INSERT INTO items (list_id, name, target_count)
             VALUES ($1, $2, $3)
             RETURNING *`,
            [list_id, name, target_count]
        );
        res.json(rows[0]);

    } catch (err) {
        console.error("Create item error:", err);
        res.status(500).json({ error: "Erro ao criar item." });
    }
});

// UPDATE ITEM
app.put("/api/items/:id", authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { name, owned_count, target_count } = req.body;

    try {
        const { rows, rowCount } = await pool.query(
            `UPDATE items 
             SET name = $1, owned_count = $2, target_count = $3
             WHERE id = $4 
             AND list_id IN (SELECT id FROM shopping_lists WHERE owner_id = $5)
             RETURNING *`,
            [name, owned_count, target_count, id, req.user.id]
        );

        if (rowCount === 0) {
            return res.status(404).json({ error: "Item não encontrado ou sem permissão." });
        }

        res.json(rows[0]);
    } catch (err) {
        console.error("Update item details error:", err);
        res.status(500).json({ error: "Erro ao atualizar item." });
    }
});

app.patch("/api/items/:id/owned", authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { owned_count } = req.body; 

    try {
        const { rows, rowCount } = await pool.query(
            `UPDATE items 
             SET owned_count = $1 
             WHERE id = $2 
             AND list_id IN (SELECT id FROM shopping_lists WHERE owner_id = $3)
             RETURNING *`,
            [owned_count, id, req.user.id]
        );

        if (rowCount === 0) {
            return res.status(404).json({ error: "Item não encontrado ou sem permissão." });
        }

        res.json(rows[0]);
    } catch (err) {
        console.error("Update status error:", err);
        res.status(500).json({ error: "Erro ao atualizar status." });
    }
});

app.delete("/api/items/:id", authMiddleware, async (req, res) => {
  const { id } = req.params;

  try {
    const { rowCount } = await pool.query(
      `DELETE FROM items 
       WHERE id = $1 
       AND list_id IN (SELECT id FROM shopping_lists WHERE owner_id = $2)`,
      [id, req.user.id]
    );

    if (rowCount === 0) {
      return res.status(404).json({ error: "Item não encontrado ou sem permissão." });
    }

    res.json({ message: "Item deletado com sucesso." });
  } catch (err) {
    console.error("Delete item error:", err);
    res.status(500).json({ error: "Erro ao deletar item." });
  }
});


/* ------------------------------------------
   UPSERT (Lists, Items)
------------------------------------------- */

// Upsert shopping list by id (create or update)
app.post("/api/lists/upsert", authMiddleware, async (req, res) => {
    const { id, name, owner_id, updated_at } = req.body;
    try {
        // Default owner_id to authenticated user if not provided
        const ownerId = owner_id || req.user.id;
        const { rows } = await pool.query(
            `INSERT INTO shopping_lists (id, name, owner_id, updated_at)
             VALUES ($1, $2, $3, COALESCE($4, CURRENT_TIMESTAMP))
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               owner_id = EXCLUDED.owner_id,
               updated_at = COALESCE(EXCLUDED.updated_at, shopping_lists.updated_at)
             WHERE COALESCE(EXCLUDED.updated_at, shopping_lists.updated_at) >= COALESCE(shopping_lists.updated_at, EXCLUDED.updated_at)
             RETURNING *`,
            [id, name, ownerId, updated_at]
        );
        res.json(rows[0]);
    } catch (err) {
        console.error("Upsert list error:", err);
        res.status(500).json({ error: "Erro ao fazer upsert da lista." });
    }
});

// Upsert item by id (create or update)
app.post("/api/items/upsert", authMiddleware, async (req, res) => {
    const { id, list_id, name, target_count, owned_count, updated_at } = req.body;
    try {
        const { rows } = await pool.query(
            `INSERT INTO items (id, list_id, name, target_count, owned_count, updated_at)
             VALUES ($1, $2, $3, COALESCE($4, 1), COALESCE($5, 0), COALESCE($6, CURRENT_TIMESTAMP))
             ON CONFLICT (id) DO UPDATE SET
               list_id = EXCLUDED.list_id,
               name = EXCLUDED.name,
               target_count = EXCLUDED.target_count,
               owned_count = EXCLUDED.owned_count,
               updated_at = COALESCE(EXCLUDED.updated_at, items.updated_at)
             WHERE COALESCE(EXCLUDED.updated_at, items.updated_at) >= COALESCE(items.updated_at, EXCLUDED.updated_at)
             RETURNING *`,
            [id, list_id, name, target_count, owned_count, updated_at]
        );
        res.json(rows[0]);
    } catch (err) {
        console.error("Upsert item error:", err);
        res.status(500).json({ error: "Erro ao fazer upsert do item." });
    }
});

/* ------------------------------------------
   SHARING LISTS
------------------------------------------- */

// Join a shared list
app.post("/api/shared/:id", authMiddleware, async (req, res) => {
    const { id } = req.params;
    try {
        // Check if the list exists
        const listCheck = await pool.query(
            "SELECT * FROM shopping_lists WHERE id = $1",
            [id]
        );
        if (listCheck.rows.length === 0) {
            return res.status(404).json({ error: "Lista não encontrada." });
        }

        // Check if user is already a member
        const membershipCheck = await pool.query(
            "SELECT * FROM list_users WHERE list_id = $1 AND user_id = $2",
            [id, req.user.id]
        );
        if (membershipCheck.rows.length > 0) {
            return res.status(400).json({ error: "Já faz parte desta lista." });
        }

        // Check if user is the owner
        if (listCheck.rows[0].owner_id === req.user.id) {
            return res.status(400).json({ error: "Não pode juntar-se à sua própria lista." });
        }

        // Add user to list_users
        await pool.query(
            "INSERT INTO list_users (list_id, user_id) VALUES ($1, $2)",
            [id, req.user.id]
        );

        res.json({ message: "Juntou-se à lista com sucesso." });

    } catch (err) {
        console.error("Join shared list error:", err);
        res.status(500).json({ error: "Erro ao juntar-se à lista." });
    }
});

// Get list of users who have access to a shared list
app.get("/api/shared/:id/users", authMiddleware, async (req, res) => {
    const { id } = req.params;
    try {
        // Verify owner
        const ownerCheck = await pool.query(
            "SELECT 1 FROM shopping_lists WHERE id = $1 AND owner_id = $2",
            [id, req.user.id]
        );
        if (ownerCheck.rows.length === 0) {
            return res.status(403).json({ error: "Sem permissão para visualizar utilizadores desta lista." });
        }

        // Get all users with access to this list
        const { rows } = await pool.query(
            `SELECT u.id, u.username FROM users u
             INNER JOIN list_users lu ON lu.user_id = u.id
             WHERE lu.list_id = $1`,
            [id]
        );
        res.json(rows);
    } catch (err) {
        console.error("Get list users error:", err);
        res.status(500).json({ error: "Erro ao obter utilizadores da lista." });
    }
});

// Remove a specific user from a shared list
// - Owners can remove anyone
// - A user can remove themselves without being the owner (leave list)
app.delete("/api/shared/:id/users/:userId", authMiddleware, async (req, res) => {
    const { id, userId } = req.params;
    try {
        const isSelf = req.user.id === userId;

        if (!isSelf) {
            // If removing someone else, require ownership
            const listCheck = await pool.query(
                "SELECT 1 FROM shopping_lists WHERE id = $1 AND owner_id = $2",
                [id, req.user.id]
            );
            if (listCheck.rows.length === 0) {
                return res.status(403).json({ error: "Sem permissão para remover utilizadores desta lista." });
            }
        }

        // Remove user from list_users
        const { rowCount } = await pool.query(
            "DELETE FROM list_users WHERE list_id = $1 AND user_id = $2",
            [id, userId]
        );

        if (rowCount === 0) {
            return res.status(404).json({ error: "Utilizador não encontrado na lista." });
        }

        res.json({ message: isSelf ? "Saiu da lista." : "Utilizador removido da lista." });

    } catch (err) {
        console.error("Remove user from shared list error:", err);
        res.status(500).json({ error: "Erro ao remover utilizador da lista." });
    }
});



/* ------------------------------------------
   SERVER START
------------------------------------------- */

app.listen(PORT, "0.0.0.0", () => {
    console.log(`🔥 Backend running at http://localhost:${PORT}`);
});
