#!/bin/bash
echo "Killing leftover processes..."
pkill -f "Electron" 2>/dev/null || true
pkill -f "vite" 2>/dev/null || true
pkill -f "frontend" 2>/dev/null || true
pkill -f "node .*vite" 2>/dev/null || true
echo "Installing ROOT dependencies..."
npm install
echo "Installing FRONTEND dependencies..."
cd frontend
npm install
cd ..
echo "Installing BACKEND dependencies..."
cd server
npm install || true   # ignore error if Docker handles install
cd ..
echo "Starting Docker containers (backend + PostgreSQL)..."
cd server
docker compose up -d
cd ..
# Wait for backend to get ready
echo "Waiting for backend to start..."
sleep 4
echo "Starting frontend + electron (concurrently)..."
npm run dev
