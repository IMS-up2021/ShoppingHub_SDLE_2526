import pkg from "pg";
import dotenv from "dotenv";
dotenv.config();
const { Pool } = pkg;

const dbUrl = process.env.DATABASE_URL;
console.log("Storage node using DB:", dbUrl);

export const pool = new Pool({ connectionString: dbUrl });
