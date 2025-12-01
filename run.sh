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
cp node_modules/sql.js/dist/sql-wasm.wasm public/assets/sql-wasm.wasm
cd ..

echo "Starting Docker containers..."
cd server
docker compose up -d --build
cd ..

echo "Waiting for backend to start..."
sleep 4

echo "Starting frontend + electron..."
npm run dev
