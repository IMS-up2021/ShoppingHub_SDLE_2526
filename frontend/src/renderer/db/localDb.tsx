import initSqlJs, { Database, SqlJsStatic } from "sql.js";

const DB_STORAGE_KEY = "localdb.sqlite";

let SQL: SqlJsStatic | null = null;
let db: Database | null = null;

export async function getLocalDb(): Promise<Database> {
	if (db) return db;

	if (!SQL) {
		SQL = await initSqlJs({
			// Place sql-wasm.wasm in public/assets to ensure correct MIME and availability
			locateFile: () => `/assets/sql-wasm.wasm`
		});
	}

	const stored = localStorage.getItem(DB_STORAGE_KEY);
	if (stored) {
		const bytes = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
		db = new SQL.Database(bytes);
		// Ensure foreign key constraints are enforced for restored connections
		db.exec("PRAGMA foreign_keys = ON;");
		return db;
	}

	const resp = await fetch("/assets/init.sql");
	if (!resp.ok) throw new Error(`Failed to load init.sql: ${resp.status}`);
	const initSql = await resp.text();

	db = new SQL.Database();
	// init.sql already contains PRAGMA foreign_keys = ON; but we enforce explicitly too
	db.exec("PRAGMA foreign_keys = ON;");
	db.exec(initSql);

	const data = db.export();
	const b64 = btoa(String.fromCharCode(...data));
	localStorage.setItem(DB_STORAGE_KEY, b64);
	return db;
}

export function persistLocalDb(): void {
	if (!db) return;
	const data = db.export();
	const b64 = btoa(String.fromCharCode(...data));
	localStorage.setItem(DB_STORAGE_KEY, b64);
}

export function isDbAccessible(): boolean {
	try {
		return !!db && !!db.exec("SELECT 1;");
	} catch {
		return false;
	}
}

export function clearLocalDb(): void {
	db = null;
	localStorage.removeItem(DB_STORAGE_KEY);
}

export function getLocalListsTable(): any[] {
    if (!db) throw new Error("Database not initialized.");
    const res = db.exec("SELECT * FROM shopping_lists WHERE sync_status != 'deleted';");
    if (res.length === 0) return [];
    const values = res[0].values;
    const columns = res[0].columns;
    return values.map(row => {
        const obj: any = {};
        row.forEach((val, idx) => {
            obj[columns[idx]] = val;
        });
        return obj;
    });
}

export function getLocalOwnedLists(): any[] {
	if (!db) throw new Error("Database not initialized.");
	const userId = localStorage.getItem('user_id');
	if (!userId) return [];
	const stmt = db.prepare(
		`SELECT sl.* FROM shopping_lists sl
		 WHERE sl.owner_id = ? AND sl.sync_status != 'deleted';`
	);
	stmt.bind([userId]);
	const lists: any[] = [];
	while (stmt.step()) lists.push(stmt.getAsObject());
	stmt.free();
	return lists;
}

export function getLocalSharedLists(): any[] {
	if (!db) throw new Error("Database not initialized.");
	const userId = localStorage.getItem('user_id');
	if (!userId) return [];
	const stmt = db.prepare(
		`SELECT sl.* FROM shopping_lists sl
		 WHERE sl.owner_id != ?`
	);
	stmt.bind([userId]);
	const lists: any[] = [];
	while (stmt.step()) lists.push(stmt.getAsObject());
	stmt.free();
	return lists;
}

export function getLocalItemsFromList(listId: string): any[] {
	if (!db) throw new Error("Database not initialized.");
	const stmt = db.prepare("SELECT * FROM items WHERE list_id = ? AND deleted = 0;");
	stmt.bind([listId]);
	const items: any[] = [];
	while (stmt.step()) items.push(stmt.getAsObject());
	stmt.free();
	return items;
}

export function getLocalUserById(id: string): any | null {
	if (!db) throw new Error("Database not initialized.");
	const stmt = db.prepare("SELECT * FROM users WHERE id = ?");
	stmt.bind([id]);
	const row = stmt.step() ? stmt.getAsObject() : null;
	stmt.free();
	return row;
}

export function getFirstLocalUser(): any | null {
	if (!db) throw new Error("Database not initialized.");
	const res = db.exec("SELECT * FROM users ORDER BY created_at ASC LIMIT 1;");
	if (res.length === 0 || res[0].values.length === 0) return null;
	const columns = res[0].columns;
	const values = res[0].values[0];
	const obj: any = {};
	values.forEach((val: any, idx: number) => { obj[columns[idx]] = val; });
	return obj;
}

export async function upsertLocalList(list: any): Promise<void> {
	const database = await getLocalDb();
	const checkStmt = database.prepare("SELECT id, updated_at FROM shopping_lists WHERE id = ?");
	checkStmt.bind([list.id]);
	const exists = checkStmt.step();
	const current = exists ? checkStmt.getAsObject() : null;
	checkStmt.free();

	// Compare timestamps if both present; only update when incoming is newer
	const incomingUpdatedAt = list.updated_at ? Date.parse(list.updated_at) : NaN;
	const currentUpdatedAt = current?.updated_at ? Date.parse(current.updated_at as any) : NaN;

	if (exists) {
		const shouldUpdate = isNaN(incomingUpdatedAt) || isNaN(currentUpdatedAt)
			? true
			: incomingUpdatedAt >= currentUpdatedAt;

		if (shouldUpdate) {
			const updateStmt = database.prepare(
				"UPDATE shopping_lists SET name = ?, owner_id = ?, sync_status = 'synced', updated_at = ? WHERE id = ?"
			);
			updateStmt.bind([list.name, list.owner_id, list.updated_at ?? Date.now(), list.id]);
			updateStmt.step();
			updateStmt.free();
		}
	} else {
		const insertStmt = database.prepare(
			"INSERT INTO shopping_lists (id, name, owner_id, sync_status, updated_at) VALUES (?, ?, ?, 'synced', ?)"
		);
		insertStmt.bind([list.id, list.name, list.owner_id, list.updated_at ?? Date.now()]);
		insertStmt.step();
		insertStmt.free();
	}
	persistLocalDb();
}

export async function upsertLocalItem(item: any): Promise<void> {
	const database = await getLocalDb();
	const checkStmt = database.prepare("SELECT id, name, name_ts, target_count_ts, target_count, owned_p, owned_n, deleted FROM items WHERE id = ?");
	checkStmt.bind([item.id]);
	const exists = checkStmt.step();
	const current = exists ? checkStmt.getAsObject() : null;
	checkStmt.free();

	// LWW for name
	const incomingNameTs = item.name_ts ?? 0;
	const currentNameTs = current?.name_ts ?? 0;

	const mergedName = incomingNameTs >= currentNameTs ? item.name : current.name;
	const mergedNameTs = Math.max(incomingNameTs, currentNameTs);

	// LWW for target_count
	const incomingTargetTs = item.target_count_ts ?? 0;
	const currentTargetTs = current?.target_count_ts ?? 0;

	const mergedTargetCount = incomingTargetTs >= currentTargetTs ? item.target_count ?? 1 : current.target_count;
	const mergedTargetTs = Math.max(incomingTargetTs, currentTargetTs);

	// LWW for deleted
	const incomingDeleted = item.deleted ?? 0;
	const currentDeleted = current?.deleted ?? 0;
	const mergedDeleted = Math.max(incomingDeleted, currentDeleted);


	// PN-counter merge for owned_count
	const mergedOwnedP = mergePN(current?.owned_p ?? '{}', item.owned_p ?? '{}');
	const mergedOwnedN = mergePN(current?.owned_n ?? '{}', item.owned_n ?? '{}');


	if (exists) {
		const updateStmt = database.prepare('UPDATE items SET list_id = ?, name = ?, name_ts = ?, target_count = ?, target_count_ts = ?, owned_p = ?, owned_n = ?, deleted = ? WHERE id = ?');
		updateStmt.bind([
			item.list_id,
			mergedName,
			mergedNameTs,
			mergedTargetCount,
			mergedTargetTs,
			mergedOwnedP,
			mergedOwnedN,
			mergedDeleted,
			item.id
		]);
		updateStmt.step();
		updateStmt.free();
	} else {
		const insertStmt = database.prepare('INSERT INTO items (id, list_id, name, name_ts, target_count, target_count_ts, owned_p, owned_n, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
		insertStmt.bind([
			item.id,
			item.list_id,
			item.name,
			item.name_ts ?? 0,
			item.target_count ?? 1,
			item.target_count_ts ?? 0,
			JSON.stringify(item.owned_p ?? {}),
			JSON.stringify(item.owned_n ?? {}),
			item.deleted ?? 0
		]);
		insertStmt.step();
		insertStmt.free();
	}
	persistLocalDb();
}

function mergePN(localJSON: string, incomingJSON: string): string {

	const local = typeof localJSON === 'string' ? JSON.parse(localJSON || '{}') : (localJSON || {});
	const incoming = typeof incomingJSON === 'string' ? JSON.parse(incomingJSON || '{}') : (incomingJSON || {});
	const merged: Record<string, number> = {};

	const keys = new Set([...Object.keys(local), ...Object.keys(incoming)]);

	keys.forEach((key) => {
		merged[key] = Math.max(local[key] ?? 0, incoming[key] ?? 0);
	});

	return JSON.stringify(merged);
}

export async function upsertLocalListUser(entry: { list_id: string; user_id: string }): Promise<void> {
	const database = await getLocalDb();
	try {
		const checkStmt = database.prepare("SELECT 1 FROM list_users WHERE list_id = ? AND user_id = ?");
		checkStmt.bind([entry.list_id, entry.user_id]);
		const exists = checkStmt.step();
		checkStmt.free();
		if (!exists) {
			const insertStmt = database.prepare("INSERT INTO list_users (list_id, user_id) VALUES (?, ?)");
			insertStmt.bind([entry.list_id, entry.user_id]);
			insertStmt.step();
			insertStmt.free();
			persistLocalDb();
		}
	} catch (e) {
		// If table doesn't exist locally, skip gracefully
		console.warn('list_users upsert skipped (table missing?):', e);
	}
}

export async function createLocalList(name: string): Promise<string> {
	const database = await getLocalDb();
	const id = crypto.randomUUID();
	const userId = localStorage.getItem('user_id')
	const now = Date.now();
	const insertStmt = database.prepare(
		"INSERT INTO shopping_lists (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?)"
	);
	insertStmt.bind([id, name, userId, now]);
	insertStmt.step();
	insertStmt.free();
	persistLocalDb();
	return id;
}

export async function createLocalItem(listId: string, name: string, ownedCount: number, targetCount: number): Promise<string> {
	const database = await getLocalDb();
	const id = crypto.randomUUID();
	const userId = localStorage.getItem('user_id')
	const user_p = { [userId]: ownedCount };
	const user_n = { [userId]: 0 };
	const now = Date.now();

	const insertStmt = database.prepare(
		"INSERT INTO items (id, list_id, name, name_ts, target_count, target_count_ts, owned_p, owned_n, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
	);
	insertStmt.bind([id, listId, name, now, targetCount, now, JSON.stringify(user_p), JSON.stringify(user_n), 0]);
	insertStmt.step();
	insertStmt.free();
	persistLocalDb();
	return id;
}

export async function deleteLocalItem(itemId: string): Promise<void> {
	const database = await getLocalDb();
	const stmt = database.prepare("DELETE FROM items WHERE id = ?");
	stmt.bind([itemId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function deleteLocalList(listId: string): Promise<void> {
	const database = await getLocalDb();
	const stmt = database.prepare("DELETE FROM shopping_lists WHERE id = ?");
	stmt.bind([listId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function markDeletedLocalList(listId: string): Promise<void> {
	const database = await getLocalDb();
	const now = Date.now();
	const stmt = database.prepare(
		"UPDATE shopping_lists SET sync_status = 'deleted', updated_at = ? WHERE id = ?"
	);
	stmt.bind([now, listId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function markDeletedLocalItem(itemId: string): Promise<void> {
	const database = await getLocalDb();
	const now = Date.now();
	const stmt = database.prepare(
		"UPDATE items SET deleted = ? WHERE id = ?"
	);
	stmt.bind([now, itemId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function updateLocalList(listId: string, name: string): Promise<void> {
	const database = await getLocalDb();
	const now = Date.now();
	const stmt = database.prepare(
		"UPDATE shopping_lists SET name = ?, sync_status = 'pending', updated_at = ? WHERE id = ?"
	);
	stmt.bind([name, now, listId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function updateLocalItem(itemId: string, name: string, nameTs: number, targetCount: number, targetCountTs: number, owned_p: Record<string, number>, owned_n: Record<string, number>): Promise<void> {
	const database = await getLocalDb();
	const now = Date.now();
	
	const stmt = database.prepare(
		"UPDATE items SET name = ?, name_ts = ?, target_count = ?, target_count_ts = ?, owned_p = ?, owned_n = ? WHERE id = ?"
	);
	stmt.bind([name, nameTs, targetCount, targetCountTs, JSON.stringify(owned_p), JSON.stringify(owned_n), itemId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function updateLocalItemOwned(itemId: string, ownedP: Record<string, number>, ownedN: Record<string, number>): Promise<void> {
	const database = await getLocalDb();
	const stmt = database.prepare(
		"UPDATE items SET owned_p = ?, owned_n = ? WHERE id = ?"
	);
	stmt.bind([JSON.stringify(ownedP), JSON.stringify(ownedN), itemId]);
	stmt.step();
	stmt.free();
	persistLocalDb();
}

export async function removeLocalListUser(listId: string, userId: string): Promise<void> {
	const database = await getLocalDb();
	try {
		const stmt = database.prepare("DELETE FROM list_users WHERE list_id = ? AND user_id = ?");
		stmt.bind([listId, userId]);
		stmt.step();
		stmt.free();
		persistLocalDb();
	} catch (e) {
		// If table doesn't exist locally, skip gracefully
		console.warn('list_users delete skipped (table missing?):', e);
	}
}