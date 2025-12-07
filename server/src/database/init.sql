CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- --------------------------------------------
-- USERS
-- --------------------------------------------
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT
);

-- --------------------------------------------
-- SHOPPING LISTS
-- --------------------------------------------
CREATE TABLE shopping_lists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    owner_id UUID REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT
);

-- --------------------------------------------
-- LIST USERS (JOIN TABLE)
-- Using single TEXT ID instead of composite key for Dynamo compatibility
-- --------------------------------------------
CREATE TABLE list_users (
    id TEXT PRIMARY KEY,  -- Composite: "list_id:user_id"
    list_id UUID REFERENCES shopping_lists(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    updated_at BIGINT
);

-- --------------------------------------------
-- ITEMS
-- --------------------------------------------
CREATE TABLE items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    list_id UUID REFERENCES shopping_lists(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    target_count INT DEFAULT 1,
    owned_count INT DEFAULT 0,
    acquired BOOLEAN GENERATED ALWAYS AS (owned_count >= target_count) STORED,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT
);

-- --------------------------------------------
-- HINTED HANDOFF TABLE
-- --------------------------------------------
CREATE TABLE hinted_handoff (
    id SERIAL PRIMARY KEY,
    target_node TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
