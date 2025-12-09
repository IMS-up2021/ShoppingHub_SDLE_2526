FROM node:20-bullseye

# Install PostgreSQL client tools (psql, pg_isready)
RUN apt-get update && apt-get install -y postgresql-client && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

# Install dependencies
COPY package.json package-lock.json* ./
RUN npm ci --silent || npm install --no-audit --no-fund

# Copy all project files
COPY . .

# Ensure startup script is executable
RUN chmod +x start_with_postgres.sh

# Expose ports:
# - 8080 → LB service
# - 7000 → Worker ZMQ backend
# - 6000 → Storage node RPC
EXPOSE 8080 7000 6000

# Default entrypoint can be overridden by docker-compose (and will be)
CMD ["node", "server.js"]
