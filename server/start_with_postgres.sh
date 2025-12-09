#!/bin/bash
set -e

NODE_NAME=$(hostname)              
DB_NAME="node_${NODE_NAME}"        
DB_SUPERUSER="postgres"
DB_PASS="password"
PGHOST="postgres"
PGPORT=5432

echo "=== Worker $NODE_NAME starting ==="
echo "DB name for this worker: $DB_NAME"

# Pass password to psql and pg_isready
export PGPASSWORD="$DB_PASS"

echo "Waiting for PostgreSQL..."
until pg_isready -h $PGHOST -p $PGPORT -U $DB_SUPERUSER > /dev/null 2>&1; do
  sleep 1
done
echo "PostgreSQL is ready."

echo "Ensuring worker DB exists..."
psql -h $PGHOST -p $PGPORT -U $DB_SUPERUSER -tc \
"SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" \
| grep -q 1 || psql -h $PGHOST -p $PGPORT -U $DB_SUPERUSER -c "CREATE DATABASE \"$DB_NAME\";"

echo "Applying schema..."
psql -h $PGHOST -p $PGPORT -U $DB_SUPERUSER -d "$DB_NAME" -f /init.sql

export DATABASE_URL="postgres://$DB_SUPERUSER:$DB_PASS@$PGHOST:$PGPORT/$DB_NAME"

echo "Worker $NODE_NAME connected to:"
echo " → $DATABASE_URL"

echo "Starting storage node + worker..."
exec node server.js
