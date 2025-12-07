# SDLE Second Assignment

SDLE Second Assignment of group T03G05.

## Shopping Hub

A full-stack shopping list application that includes:

- **Electron** (desktop application)
- **React + Vite** (frontend renderer)
- **Node.js + Express** (backend API)
- **PostgreSQL via Docker** (database)

---

## Running the Entire Project

### Run everything

```bash
./run.sh $NUM_SERVERS
```

Example of 6 servers:

```bash
./run.sh 6
```

This launches:
- Docker
- Backend
- Vite frontend
- Electron app

---

## Running Components Individually

### Frontend Only

```bash
cd frontend
npm install
npm run dev
```
Accessible at:  
👉 http://localhost:5173

---

### Backend Only
```bash
cd server
docker compose up -d
```

API at:  
👉 http://localhost:4000

---

## Building for Production

### Build frontend:
```bash
cd frontend
npm run build
```

### Launch Electron with production bundle:
```bash
npm run build:electron
```
---

## Populate the database

### Server
```bash
docker exec -i shoppinghub-db psql -U postgres -d shoppinghub < server/database/populate.sql
````

---

### Group members:

1. Francisco Araújo (up201806326@edu.fe.up.pt)
2. Inês Soares (up202108852@edu.fe.up.pt)
3. Leandro Martins (up202208001@edu.fe.up.pt)
