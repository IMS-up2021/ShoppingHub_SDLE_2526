import { execSync } from "child_process";
import fs from "fs";

//
// ==================== CONFIG ====================
//

// run chaos forever until CTRL+C
const CHAOS_INTERVAL = 5000;   // every N ms, monkey chooses an action
const MIN_DOWN_TIME = 2000;
const MAX_DOWN_TIME = 8000;

const ENABLE_KILL = true;
const ENABLE_PARTITION = false;
const ENABLE_LB_ATTACK = false;

const LOG_FILE = "chaos.log";

//
// ==================== LOGGER ====================
//

function log(msg) {
    const line = `[${new Date().toISOString()}] ${msg}`;
    console.log(line);
    fs.appendFileSync(LOG_FILE, line + "\n");
}

//
// ==================== DOCKER HELPERS ====================
//

// list containers with name containing "server" (your workers)
function getWorkerContainers() {
    try {
        const output = execSync("docker ps --format '{{.Names}}'").toString().trim().split("\n");
        return output.filter(name => name.includes("server"));
    } catch (err) {
        log("ERROR listing containers: " + err.message);
        return [];
    }
}

// randomly kill a worker container
function killRandomWorker() {
    const workers = getWorkerContainers();
    if (workers.length === 0) {
        log("No worker containers found.");
        return;
    }

    const victim = workers[Math.floor(Math.random() * workers.length)];
    log(`Chaos Monkey KILLS worker: ${victim}`);

    try {
        execSync(`docker kill ${victim}`);
    } catch (err) {
        log(`ERROR killing container ${victim}: ${err.message}`);
    }

    // schedule restart
    const delay = rand(MIN_DOWN_TIME, MAX_DOWN_TIME);
    log(`Restarting ${victim} in ${delay}ms`);

    setTimeout(() => {
        try {
            execSync(`docker start ${victim}`);
            log(`Restarted worker: ${victim}`);
        } catch (err) {
            log(`ERROR restarting ${victim}: ${err.message}`);
        }
    }, delay);
}

// kill load balancer (if enabled)
function killLoadBalancer() {
    if (!ENABLE_LB_ATTACK) return;

    const LB_NAME = "lb";

    log(`Chaos Monkey attacks LB: ${LB_NAME}`);

    try {
        execSync(`docker kill ${LB_NAME}`);
    } catch (err) {
        log(`ERROR killing LB: ${err.message}`);
    }

    const delay = rand(3000, 10000);
    log(`Restarting LB in ${delay}ms`);

    setTimeout(() => {
        try {
            execSync(`docker start ${LB_NAME}`);
            log(`LB restarted: ${LB_NAME}`);
        } catch (err) {
            log(`ERROR restarting LB: ${err.message}`);
        }
    }, delay);
}

// network partition: disconnect & reconnect
function partitionRandomWorker() {
    if (!ENABLE_PARTITION) return;

    const workers = getWorkerContainers();
    if (workers.length === 0) return;

    const victim = workers[Math.floor(Math.random() * workers.length)];
    log(`Network Partition on: ${victim}`);

    try {
        execSync(`docker network disconnect server_default ${victim}`);
    } catch (err) {
        log(`ERROR disconnecting network for ${victim}: ${err.message}`);
    }

    const delay = rand(MIN_DOWN_TIME, MAX_DOWN_TIME);

    setTimeout(() => {
        try {
            execSync(`docker network connect server_default ${victim}`);
            log(`Network Reconnected: ${victim}`);
        } catch (err) {
            log(`ERROR reconnecting ${victim}: ${err.message}`);
        }
    }, delay);
}

//
// ==================== UTILS ====================
//

function rand(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}


//
// ==================== CHAOS LOOP ====================
//

log("=== CHAOS MONKEY STARTED ===");

async function chaosLoop() {
    while (true) {

        const choice = rand(1, 100);

        if (choice <= 70 && ENABLE_KILL) {
            killRandomWorker();

        } else if (choice <= 85 && ENABLE_LB_ATTACK) {
            killLoadBalancer();

        } else if (choice <= 100 && ENABLE_PARTITION) {
            partitionRandomWorker();
        }

        await new Promise(res => setTimeout(res, CHAOS_INTERVAL));
    }
}

chaosLoop();
