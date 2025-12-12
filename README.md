# ShoppingHub - Distributed & Offline-First System

**ShoppingHub** is a robust, full-stack shopping list application designed to demonstrate distributed system concepts. It features an offline-first React frontend (using local SQLite) that synchronizes with a custom-built distributed backend cluster.

## Architecture

The system is composed of three main layers:

1.  **Frontend (Local-First):**
    *   **Tech:** React, Vite, Electron, SQLite (`sql.js`).
    *   **Behavior:** All data is stored locally first using SQLite in the browser/desktop. The app works fully offline. When online, it synchronizes with the server using a custom sync protocol (Last-Write-Wins).

2.  **Load Balancer (Entry Point):**
    *   **Tech:** Node.js, ZeroMQ (`ROUTER`).
    *   **Behavior:** Exposes a public HTTP API (`:8080`). It acts as a transparent proxy, wrapping HTTP requests into ZeroMQ messages and forwarding them to workers via a Round-Robin strategy.

3.  **Distributed Backend Cluster (Dynamo-Style):**
    *   **Tech:** Node.js, ZeroMQ (`DEALER`/`REP`), PostgreSQL.
    *   **Coordinator:** Handles replication (N), read/write quorums (R/W), and consistent hashing (Ring topology).
    *   **Storage Node:** Each worker manages its own slice of data in a dedicated PostgreSQL database/schema.
    *   **Reliability:** Implements **Hinted Handoff** to retry writes if a replica node is temporarily down.

---

## Quick Start

The easiest way to spin up the entire cluster (Load Balancer + N Workers + Postgres + Frontend) is using the orchestration script.

### Prerequisites
*   **Docker & Docker Compose** (running)
*   **Node.js** (v18+)
*   **npm**

### Run the Cluster
Use the `run.sh` script to install dependencies, build Docker images, and launch the environment.

```bash
# Usage: ./run.sh [number_of_workers]
# Default is 3 workers if not specified.

./run.sh 3
```

**This script performs the following:**
1.  Installs root and frontend dependencies.
2.  Configures `sql-wasm` for the frontend.
3.  Tears down old containers and rebuilds the backend images.
4.  Starts the **Postgres** container.
5.  Starts the **Load Balancer** on port `8080`.
6.  Starts **3 Worker Nodes** (scaled via Docker Compose).
7.  Launches the **Vite** development server.

> **Note:** The Electron window will open automatically once the frontend is ready.

---

## Running Tests

The project includes an integration test suite that verifies the distributed logic (replication, failover, and sync).

```bash
# Run the full environment and execute tests
./run.sh --test
```

---

## Manual Setup

If you prefer to run components individually for debugging:

### 1. Start the Backend Cluster
This launches the database, load balancer, and worker nodes.

```bash
cd server
docker compose up -d --scale server=3 --build
```

*   **API URL:** `http://localhost:8080`
*   **Postgres:** Port `5432`

### 2. Start the Frontend (Renderer)
Run the React application in a browser.

```bash
cd frontend
npm install
npm run dev
```
*   **URL:** `http://localhost:5173`

### 3. Start Electron (Desktop Wrapper)
Launch the desktop application wrapper.

```bash
# From the root directory
npm start
```

---

## Building for Production

### Frontend Build
Compiles the React application into static files.
```bash
cd frontend
npm run build
```

### Electron Distribution
Packages the application for your OS (Windows/Mac/Linux).
```bash
npm run build:electron
```

---

## Database & Persistence

### Local Data (Frontend)
The frontend uses `sql.js` (WebAssembly SQLite). The database file is persisted in the browser's/Electron's `localStorage` as a base64 string under the key `localdb.sqlite`.

### Server Data (Backend)
The backend uses a shared **PostgreSQL** container, but logical separation is enforced.
*   Each worker node creates its own logical database (e.g., `node_server-1`, `node_server-2`) to simulate distinct physical storage nodes.
*   **Hinted Handoff** data is stored in a dedicated table to ensure eventual consistency.

**Populating Data:**
Because of the distributed architecture (consistent hashing), manually inserting SQL into one node's database is **not recommended** as it bypasses replication. Use the API or the application UI to create data that replicates correctly.

---

## Group Members

1.  **Francisco Araújo** (up201806326@edu.fe.up.pt)
2.  **Inês Soares** (up202108852@edu.fe.up.pt)
3.  **Leandro Martins** (up202208001@edu.fe.up.pt)