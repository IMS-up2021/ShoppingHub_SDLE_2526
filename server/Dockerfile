FROM node:20-bullseye

WORKDIR /usr/src/app

COPY package.json package-lock.json* ./
RUN npm ci --silent || npm install --no-audit --no-fund

# Copy all server files
COPY . .

# Expose ports LB (8080), worker RPC (6000) and internal backend RPC (7000)
EXPOSE 8080 7000 6000

# Default command starts the worker server (server.js)
CMD [ "node", "server.js" ]
