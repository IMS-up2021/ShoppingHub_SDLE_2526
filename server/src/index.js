import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { pool } from "./database/db.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4000;

// ----------------------------------------
// TEST ROUTES
// ----------------------------------------

app.get("/", (req, res) => {
    res.send("ShoppingHub Backend Running!");
});

// Get all lists
app.get("/api/lists", async (req, res) => {
    const { rows } = await pool.query("SELECT * FROM shopping_lists");
    res.json(rows);
});

// Create a list
app.post("/api/lists", async (req, res) => {
    const { name, owner_id } = req.body;

    const { rows } = await pool.query(
        `INSERT INTO shopping_lists (name, owner_id)
     VALUES ($1, $2)
     RETURNING *`,
        [name, owner_id]
    );

    res.json(rows[0]);
});

// Get items from list
app.get("/api/lists/:id/items", async (req, res) => {
    const { id } = req.params;

    const { rows } = await pool.query(
        "SELECT * FROM items WHERE list_id = $1",
        [id]
    );

    res.json(rows);
});

// Add new item
app.post("/api/items", async (req, res) => {
    const { list_id, name, target_count } = req.body;

    const { rows } = await pool.query(
        `INSERT INTO items (list_id, name, target_count)
     VALUES ($1, $2, $3)
     RETURNING *`,
        [list_id, name, target_count]
    );

    res.json(rows[0]);
});

// ----------------------------------------

app.listen(PORT, () => {
    console.log(`Backend running at http://localhost:${PORT}`);
});
