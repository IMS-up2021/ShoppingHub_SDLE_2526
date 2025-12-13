#!/usr/bin/env node
import axios from "axios";
import fs from "fs";

// ===================== CONFIG =====================

const BASE_URL = "http://localhost:8080";
const CONCURRENT_USERS = 50;
const REQUEST_INTERVAL = 200; // ms
const LOG_FILE = "load_test.log";

// ===================== LOGGER =====================

function log(msg) {
    const line = `[${new Date().toISOString()}] ${msg}`;
    console.log(line);
    fs.appendFileSync(LOG_FILE, line + "\n");
}

// ===================== HELPERS =====================

function rand(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomName() {
    const names = ["Bananas", "Milk", "Tomatoes", "Pasta", "Cereal", "Coffee", "Apples", "Juice"];
    return `${names[rand(0, names.length - 1)]} ${rand(1, 99)}`;
}

function randomQuantity() {
    return rand(1, 10);
}

// ===================== AXIOS =====================

const http = axios.create({
    baseURL: BASE_URL,
    timeout: 8000,
    validateStatus: () => true
});

// ===================== START BARRIER =====================

let startSignalResolve;
const startSignal = new Promise(res => (startSignalResolve = res));

// ===================== AUTH =====================

async function registerUser(username, email, password) {
    const res = await http.post("/api/register", { username, email, password });
    if (res.status === 200 && res.data.token) {
        log(`REGISTER OK ${email}`);
        return res.data.token;
    }
    return null;
}

async function loginUser(email, password) {
    const res = await http.post("/api/login", { email, password });
    if (res.status === 200 && res.data.token) {
        log(`LOGIN OK ${email}`);
        return res.data.token;
    }
    return null;
}

async function getMe(token) {
    const res = await http.get("/api/me", {
        headers: { Authorization: `Bearer ${token}` }
    });
    return res.status === 200 ? res.data : null;
}

// ===================== LISTS =====================

async function createList(token) {
    const res = await http.post(
        "/api/lists",
        { name: `List ${rand(1, 9999)}` },
        { headers: { Authorization: `Bearer ${token}` } }
    );
    return res.status === 200 ? res.data.id : null;
}

async function getLists(token, ownerId) {
    const res = await http.get(`/api/lists?owner_id=${ownerId}`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    return res.status === 200 ? res.data : [];
}

async function getSharedLists(token) {
    const res = await http.get("/api/lists/shared", {
        headers: { Authorization: `Bearer ${token}` }
    });
    return res.status === 200 ? res.data : [];
}

async function joinSharedList(token, listId) {
    const res = await http.post(
        `/api/shared/${listId}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
    );
    return res.status === 200;
}

async function leaveSharedList(token, listId, userId) {
    const res = await http.delete(
        `/api/shared/${listId}/users/${userId}`,
        { headers: { Authorization: `Bearer ${token}` } }
    );
    return res.status === 200;
}

async function getListUsers(token, listId) {
    const res = await http.get(`/api/shared/${listId}/users`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    return res.status === 200 ? res.data : [];
}

// ===================== ITEMS =====================

async function getListItems(token, listId) {
    const res = await http.get(`/api/lists/${listId}/items`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    return res.status === 200 ? res.data : [];
}

async function createItem(token, listId) {
    const res = await http.post(
        "/api/items",
        {
            list_id: listId,
            name: randomName(),
            target_count: randomQuantity()
        },
        { headers: { Authorization: `Bearer ${token}` } }
    );
    return res.status === 200 ? res.data.id : null;
}

async function updateItem(token, itemId) {
    await http.put(
        `/api/items/${itemId}`,
        {
            name: randomName(),
            target_count: randomQuantity()
        },
        { headers: { Authorization: `Bearer ${token}` } }
    );
}

async function patchOwned(token, itemId, userId) {
    const delta = rand(1, 3);
    await http.patch(
        `/api/items/${itemId}/owned`,
        { owned_p: { [userId]: delta } },
        { headers: { Authorization: `Bearer ${token}` } }
    );
}

async function deleteItem(token, itemId) {
    await http.delete(`/api/items/${itemId}`, {
        headers: { Authorization: `Bearer ${token}` }
    });
}

// ===================== USER SIM =====================

async function simulateUser(userIndex) {
    const email = `user_${String(userIndex).padStart(4, "0")}@example.com`;
    const username = `user_${userIndex}`;
    const password = "password123";

    let token = await registerUser(username, email, password);
    if (!token) token = await loginUser(email, password);
    if (!token) return;

    const me = await getMe(token);
    if (!me) return;
    const userId = me.id;

    const ownedLists = [];
    const sharedLists = [];

    await startSignal;
    log(`USER ${userIndex} STARTED`);

    while (true) {
        const dice = rand(1, 100);

        try {
            if (dice <= 15) {
                const id = await createList(token);
                if (id) ownedLists.push({ id, items: [] });

            } else if (dice <= 35 && ownedLists.length) {
                const l = ownedLists[rand(0, ownedLists.length - 1)];
                const itemId = await createItem(token, l.id);
                if (itemId) l.items.push(itemId);

            } else if (dice <= 50 && ownedLists.length) {
                const l = ownedLists[rand(0, ownedLists.length - 1)];
                if (l.items.length)
                    await updateItem(token, l.items[rand(0, l.items.length - 1)]);

            } else if (dice <= 60 && ownedLists.length) {
                const l = ownedLists[rand(0, ownedLists.length - 1)];
                if (l.items.length)
                    await patchOwned(token, l.items[rand(0, l.items.length - 1)], userId);

            } else if (dice <= 70 && ownedLists.length) {
                const l = ownedLists[rand(0, ownedLists.length - 1)];
                if (l.items.length) {
                    const i = l.items.splice(rand(0, l.items.length - 1), 1)[0];
                    await deleteItem(token, i);
                }

            } else if (dice <= 80) {
                const lists = await getSharedLists(token);
                if (lists.length) {
                    const l = lists[rand(0, lists.length - 1)];
                    if (await joinSharedList(token, l.id))
                        sharedLists.push({ id: l.id, items: [] });
                }

            } else if (dice <= 90 && sharedLists.length) {
                const l = sharedLists[rand(0, sharedLists.length - 1)];
                const itemId = await createItem(token, l.id);
                if (itemId) l.items.push(itemId);

            } else if (dice <= 95 && sharedLists.length) {
                const l = sharedLists[rand(0, sharedLists.length - 1)];
                await getListUsers(token, l.id);

            } else if (sharedLists.length) {
                const l = sharedLists.splice(rand(0, sharedLists.length - 1), 1)[0];
                await leaveSharedList(token, l.id, userId);
            }

        } catch (e) {
            log(`USER ${userIndex} ERROR ${e.message}`);
        }

        await new Promise(r => setTimeout(r, REQUEST_INTERVAL));
    }
}

// ===================== MAIN =====================

async function main() {
    log(`=== PREPARING ${CONCURRENT_USERS} USERS ===`);

    for (let i = 0; i < CONCURRENT_USERS; i++) {
        simulateUser(i);
    }

    setTimeout(() => {
        log("=== ALL USERS START ===");
        startSignalResolve();
    }, 3000);
}

main();
