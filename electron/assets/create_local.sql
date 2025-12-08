PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS list_users;
DROP TABLE IF EXISTS items;
DROP TABLE IF EXISTS shopping_lists;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
    id TEXT PRIMARY KEY, -- Using UUID instead of auto-increment to ensure uniqueness across local and server DB for offline-first sync
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    sync_status TEXT DEFAULT 'pending' -- Tracks sync state with server: 'pending' = local changes not sent, 'synced' = matches server, 'deleted' = locally deleted, 'conflict' = conflict with server
);

CREATE TABLE shopping_lists (
    id TEXT PRIMARY KEY, -- UUID to avoid collisions when syncing between local and server DB
    name TEXT NOT NULL,
    owner_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    sync_status TEXT DEFAULT 'pending', -- Tracks sync state with server: 'pending', 'synced', 'deleted', 'conflict'
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE list_users (
    list_id TEXT,
    user_id TEXT,
    PRIMARY KEY (list_id, user_id),
    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE items (
    id TEXT PRIMARY KEY, -- UUID for offline-safe uniqueness across devices
    list_id TEXT,
    name TEXT NOT NULL,
    target_count INTEGER DEFAULT 1,
    owned_count INTEGER DEFAULT 0,
    acquired INTEGER GENERATED ALWAYS AS (owned_count >= target_count) STORED,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    sync_status TEXT DEFAULT 'pending', -- Tracks sync state with server: 'pending', 'synced', 'deleted', 'conflict'
    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE
);
