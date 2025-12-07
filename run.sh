#!/bin/bash
set -e

#############################################
# PARSE ARGUMENTS
#############################################

RUN_TESTS=false
SERVERS=3   # default

for arg in "$@"; do
    if [[ "$arg" == "--test" ]]; then
        RUN_TESTS=true
    elif [[ "$arg" =~ ^[0-9]+$ ]]; then
        SERVERS=$arg
    fi
done

echo "→ Worker count: $SERVERS"
echo "→ Run tests: $RUN_TESTS"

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
cp node_modules/sql.js/dist/sql-wasm.wasm public/assets/sql-wasm.wasm
cd ..

#############################################
# 3. Start Dynamo cluster
#############################################
echo "Starting Dynamo cluster..."
cd server

# Shutdown any previous cluster
docker compose down -v 2>/dev/null || true

echo "→ Starting $SERVERS worker nodes..."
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
# 5. Wait for workers & LB to initialize
#############################################
echo "Waiting for workers & LB to initialize..."
sleep 4

cd ..

#############################################
# 6. Start frontend and Run TESTS 
#############################################
echo "Starting frontend..."
npm run dev &

sleep 5

if $RUN_TESTS; then
    echo "=============================="
    echo "     RUNNING TEST SUITE"
    echo "=============================="

    cd test
    npm install
    npm run test

    exit 0
fi