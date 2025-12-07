#!/bin/bash
set -e

#############################################
# 0. Kill leftover local processes
#############################################
echo "Killing leftover processes..."
pkill -f "Electron" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true
pkill -f "frontend" 2>/dev/null || true
pkill -f "node .*vite" 2>/dev/null || true


#############################################
# 1. Install root dependencies
#############################################
echo "Installing ROOT dependencies..."
npm install


#############################################
# 2. Install frontend dependencies
#############################################
echo "Installing FRONTEND dependencies..."
cd frontend
npm install
cd ..


#############################################
# 3. Start Dynamo cluster
#############################################
echo "Starting Dynamo cluster (LB + N servers)..."
cd server

SERVERS=${1:-3}
echo "→ Starting $SERVERS worker nodes..."

# Shutdown previous cluster
docker compose down -v 2>/dev/null || true

# Build & boot cluster
WORKER_COUNT=$SERVERS docker compose up -d --build --scale server=$SERVERS

#############################################
# 4. Wait for PostgreSQL to accept connections
#############################################
echo "Waiting for PostgreSQL to accept connections..."

until docker exec server-postgres-1 pg_isready -U postgres > /dev/null 2>&1; do
    printf "."
    sleep 1
done

echo ""
echo "PostgreSQL socket is open. Checking SQL initialization..."

until docker exec server-postgres-1 psql -U postgres -d shoppingdb -c "SELECT 1;" > /dev/null 2>&1; do
    printf "."
    sleep 1
done

echo ""
echo "PostgreSQL is fully initialized!"


#############################################
# 5. Wait for workers to bind ZMQ + join ring
#############################################
echo "Waiting for workers & LB to initialize..."
sleep 4

cd ..


#############################################
# 6. Start frontend
#############################################
echo "Starting frontend..."
npm run dev
