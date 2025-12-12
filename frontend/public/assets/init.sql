PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS list_users;
DROP TABLE IF EXISTS items;
DROP TABLE IF EXISTS shopping_lists;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
    id TEXT PRIMARY KEY, -- Using UUID instead of auto-increment to ensure uniqueness across local and server DB for offline-first sync
    username TEXT UNIQUE NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at INTEGER -- Store as milliseconds since epoch to match server BIGINT
);

CREATE TABLE shopping_lists (
    id TEXT PRIMARY KEY, -- UUID to avoid collisions when syncing between local and server DB
    name TEXT NOT NULL,
    owner_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at INTEGER, -- Store as milliseconds since epoch to match server BIGINT
    sync_status TEXT DEFAULT 'created' -- Tracks sync state with server: 'created', 'pending', 'synced', 'deleted', 'conflict'
);

CREATE TABLE list_users (
    list_id TEXT,
    user_id TEXT,
    PRIMARY KEY (list_id, user_id),
    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE
);

CREATE TABLE items (
    id TEXT PRIMARY KEY, 
    list_id TEXT NOT NULL,

    -- LWW for name
    name TEXT NOT NULL,
    name_ts INTEGER DEFAULT 0,

    -- LWW for target_count
    target_count INTEGER DEFAULT 1,
    target_count_ts INTEGER DEFAULT 0,

    -- PN-counter for owned_count
    owned_p TEXT DEFAULT '{}',
    owned_n TEXT DEFAULT '{}',
    
    -- Tombstone
    deleted INTEGER DEFAULT 0,

    updated_at INTEGER DEFAULT 0,
    
    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE
);
