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

// AXIOS instance
const http = axios.create({
    baseURL: BASE_URL,
    timeout: 8000,
    validateStatus: () => true
});

// ===================== START BARRIER =====================
// All users wait for this Promise to resolve, then start at once.

let startSignalResolve;
const startSignal = new Promise(res => startSignalResolve = res);

// ===================== API CALLS =====================

async function registerUser(username, email, password) {
    try {
        const res = await http.post("/api/register", {
            username,
            email,
            password
        });

        if (res.status === 200 && res.data.token) {
            log(`REGISTER OK ${email}`);
            return res.data.token;
        }
        log(`REGISTER FAILED ${email}`);
        return null;
    } catch (err) {
        log(`REGISTER ERROR ${email}: ${err.message}`);
        return null;
    }
}

async function loginUser(email, password) {
    try {
        const res = await http.post("/api/login", { email, password });
        if (res.status === 200 && res.data.token) {
            log(`LOGIN OK ${email}`);
            return res.data.token;
        }
        log(`LOGIN FAILED ${email}`);
        return null;
    } catch (err) {
        log(`LOGIN ERROR ${email}: ${err.message}`);
        return null;
    }
}

async function getMe(token) {
    try {
        const res = await http.get("/api/me", {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 200 && res.data.id) return res.data;
        log(`GET /me failed`);
        return null;
    } catch (err) {
        log(`GET /me error: ${err.message}`);
        return null;
    }
}

async function createList(token, ownerId) {
    try {
        const res = await http.post("/api/lists", {
            name: "List " + rand(1, 9999),
            owner_id: ownerId
        }, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 200 && res.data.id) {
            log(`CREATE LIST OK id=${res.data.id}`);
            return res.data.id;
        }
        return null;
    } catch (err) {
        log(`CREATE LIST ERROR: ${err.message}`);
        return null;
    }
}

async function getLists(token, ownerId) {
    try {
        const res = await http.get(`/api/lists?owner_id=${ownerId}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 200 && Array.isArray(res.data)) return res.data;
        return [];
    } catch (err) {
        log(`GET LISTS ERROR: ${err.message}`);
        return [];
    }
}

async function getListItems(token, listId) {
    try {
        const res = await http.get(`/api/lists/${listId}/items`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 200 && Array.isArray(res.data)) return res.data;
        return [];
    } catch (err) {
        log(`GET ITEMS ERROR: ${err.message}`);
        return [];
    }
}

async function createItem(token, listId) {
    try {
        const res = await http.post("/api/items", {
            list_id: listId,
            name: randomName(),
            target_count: randomQuantity()
        }, {
            headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 200 && res.data.id) {
            log(`CREATE ITEM OK id=${res.data.id}`);
            return res.data.id;
        }
        return null;
    } catch (err) {
        log(`CREATE ITEM ERROR: ${err.message}`);
        return null;
    }
}

async function updateItem(token, itemId) {
    try {
        await http.put(`/api/items/${itemId}`, {
            name: randomName(),
            target_count: randomQuantity()
        }, {
            headers: { Authorization: `Bearer ${token}` }
        });
        log(`UPDATE ITEM OK id=${itemId}`);
    } catch (err) {
        log(`UPDATE ITEM ERROR: ${err.message}`);
    }
}

async function deleteItem(token, itemId) {
    try {
        await http.delete(`/api/items/${itemId}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        log(`DELETE ITEM OK id=${itemId}`);
    } catch (err) {
        log(`DELETE ITEM ERROR: ${err.message}`);
    }
}

async function patchOwned(token, itemId) {
    try {
        await http.patch(`/api/items/${itemId}/owned`, {
            owned_count: rand(0, 5)
        }, {
            headers: { Authorization: `Bearer ${token}` }
        });
        log(`PATCH OWNED OK id=${itemId}`);
    } catch (err) {
        log(`PATCH OWNED ERROR: ${err.message}`);
    }
}

// ===================== USER SIMULATION =====================

async function simulateUser(userIndex) {
    // ----------- REGISTER UNIQUE USER -----------
    const email = `user_${String(userIndex).padStart(4, "0")}@example.com`;
    const username = `user_${userIndex}`;
    const password = "password123";

    let token = await registerUser(username, email, password);
    if (!token) token = await loginUser(email, password);
    if (!token) return;

    const me = await getMe(token);
    if (!me) return;
    const userId = me.id;

    const lists = [];

    // 🔥 WAIT HERE UNTIL ALL USERS ARE READY
    await startSignal;

    log(`USER ${userIndex} started simultaneously!`);

    // ----------- MAIN LOOP -----------
    while (true) {
        const dice = rand(1, 100);

        try {
            if (dice <= 15) {
                const listId = await createList(token, userId);
                if (listId) lists.push({ id: listId, items: [] });

            } else if (dice <= 40) {
                if (lists.length > 0) {
                    const list = lists[rand(0, lists.length - 1)];
                    const itemId = await createItem(token, list.id);
                    if (itemId) list.items.push(itemId);
                }

            } else if (dice <= 60) {
                if (lists.length > 0) {
                    const list = lists[rand(0, lists.length - 1)];
                    if (list.items.length > 0) {
                        const itemId = list.items[rand(0, list.items.length - 1)];
                        await updateItem(token, itemId);
                    }
                }

            } else if (dice <= 70) {
                if (lists.length > 0) {
                    const list = lists[rand(0, lists.length - 1)];
                    if (list.items.length > 0) {
                        await patchOwned(token, list.items[rand(0, list.items.length - 1)]);
                    }
                }

            } else if (dice <= 80) {
                if (lists.length > 0) {
                    const list = lists[rand(0, lists.length - 1)];
                    if (list.items.length > 0) {
                        const idx = rand(0, list.items.length - 1);
                        const itemId = list.items.splice(idx, 1)[0];
                        await deleteItem(token, itemId);
                    }
                }

            } else if (dice <= 90) {
                if (lists.length > 0) {
                    const list = lists[rand(0, lists.length - 1)];
                    const items = await getListItems(token, list.id);
                    list.items = items.map(i => i.id);
                }

            } else {
                // LOGIN AGAIN
                log(`USER ${userIndex} LOGIN AGAIN`);
                token = await loginUser(email, password);
            }

        } catch (err) {
            log(`USER ${userIndex} ERROR: ${err.message}`);
        }

        await new Promise(r => setTimeout(r, REQUEST_INTERVAL));
    }
}

// ===================== MAIN =====================

async function main() {
    log(`=== PREPARING USERS... (${CONCURRENT_USERS}) ===`);

    // Start user preparations (registration)
    const allUsersReady = [];
    for (let i = 0; i < CONCURRENT_USERS; i++) {
        allUsersReady.push(simulateUser(i));
    }

    // Short delay so users can register/login
    setTimeout(() => {
        log("=== ALL USERS BEGIN NOW ===");
        startSignalResolve();  // RELEASE ALL USERS AT THE SAME TIME
    }, 3000);
}

main();
