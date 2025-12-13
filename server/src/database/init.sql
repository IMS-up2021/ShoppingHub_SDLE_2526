CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ===================================================
-- USERS
-- ===================================================
CREATE TABLE users (
    id UUID PRIMARY KEY,
    username VARCHAR(50) NOT NULL,
    email VARCHAR(100) NOT NULL,
    password VARCHAR(255) NOT NULL,

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_username ON users(username);

-- ===================================================
-- SHOPPING LISTS
-- ===================================================
CREATE TABLE shopping_lists (
    id UUID PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    owner_id UUID NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    deleted BIGINT DEFAULT 0,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_shopping_lists_owner_id ON shopping_lists(owner_id);

-- ===================================================
-- LIST USERS
-- ===================================================
CREATE TABLE list_users (
    id TEXT PRIMARY KEY,              -- "list_id:user_id"
    list_id UUID NOT NULL,
    user_id UUID NOT NULL,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_list_users_list_id ON list_users(list_id);
CREATE INDEX idx_list_users_user_id ON list_users(user_id);

-- ===================================================
-- ITEMS
-- ===================================================
CREATE TABLE items (
    id UUID PRIMARY KEY,
    list_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL,
    name_ts BIGINT,

    target_count INT DEFAULT 1,
    target_count_ts BIGINT,

    owned_p JSONB DEFAULT '{}'::JSONB,
    owned_n JSONB DEFAULT '{}'::JSONB,

    deleted BIGINT DEFAULT 0,
    updated_at BIGINT NOT NULL
);

CREATE INDEX idx_items_list_id ON items(list_id);

-- ===================================================
-- OPLOG
-- ===================================================
CREATE TABLE oplog (
    op_id UUID PRIMARY KEY,
    table_name TEXT NOT NULL,
    pk_name TEXT NOT NULL,
    pk_value TEXT NOT NULL,
    op_type TEXT NOT NULL CHECK (op_type IN ('PUT', 'DELETE')),
    payload JSONB NOT NULL,
    ts BIGINT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX oplog_ts_idx ON oplog(ts);
CREATE INDEX oplog_pk_idx ON oplog(table_name, pk_value);
