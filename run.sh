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

# Shutdown previous cluster
echo "→ Shutting down previous cluster..."
docker compose down -v 2>/dev/null || true

echo "→ Removing old stale containers..."
docker ps -aq --filter "name=server-server" | xargs -r docker rm -f
docker ps -aq --filter "name=server-lb" | xargs -r docker rm -f

echo "→ Removing old images..."
docker images -q | grep server-server | xargs -r docker rmi -f
docker images -q | grep server-lb | xargs -r docker rmi -f

echo "→ Pruning dangling Docker resources..."
docker system prune -af --volumes || true

echo "→ Building images with NO CACHE..."
WORKER_COUNT=$SERVERS docker compose build --no-cache --force-rm

echo "→ Starting $SERVERS worker nodes..."
WORKER_COUNT=$SERVERS docker compose up -d --force-recreate --scale server=$SERVERS


#############################################
# 5. Wait for workers & LB to initialize
#############################################
echo "Waiting for workers & LB to initialize..."
sleep 10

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