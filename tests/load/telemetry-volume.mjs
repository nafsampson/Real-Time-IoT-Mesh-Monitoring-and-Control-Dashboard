// Summary: Run an accelerated telemetry volume test against an isolated Smart X API.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({
    options: {
        sensors: { type: "string", default: "20" },
        "readings-per-sensor": { type: "string", default: "17280" },
    },
});

function positiveInteger(input, name, maximum) {
    const value = Number(input);
    if (!/^\d+$/.test(input) || !Number.isSafeInteger(value) || value < 1 || value > maximum) {
        throw new Error(name + " must be an integer between 1 and " + maximum + ".");
    }
    return value;
}

const sensorCount = positiveInteger(values.sensors, "--sensors", 100);
const readingsPerSensor = positiveInteger(values["readings-per-sensor"], "--readings-per-sensor", 100000);
const expected = sensorCount * readingsPerSensor;
if (expected > 1000000) throw new Error("This preset supports up to 1,000,000 readings per run.");

const project = fileURLToPath(new URL("../../SmartX/SmartX.Api/SmartX.Api.csproj", import.meta.url));
const temporary = await mkdtemp(path.join(tmpdir(), "smartx-volume-"));
const output = path.join(temporary, "build");
const key = randomBytes(32).toString("hex");
const env = {
    ...process.env,
    DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    DOTNET_ENVIRONMENT: "Development",
    ASPNETCORE_ENVIRONMENT: "Development",
    Access__OperatorKey: key,
    FileEncryption__Key: randomBytes(32).toString("hex"),
    Media__Directory: path.join(temporary, "media"),
    Access__SessionKeyDirectory: path.join(temporary, "session-keys"),
    Logging__LogLevel__Default: "Warning",
    "Logging__LogLevel__Microsoft.Hosting.Lifetime": "Information",
};

let api;
let baseUrl;
let cookie;

async function call(route, { method = "GET", body, status = 200 } = {}) {
    const headers = new Headers();
    if (cookie) headers.set("Cookie", cookie);
    if (method !== "GET") headers.set("X-SmartX-Request", "1");
    if (body !== undefined) headers.set("Content-Type", "application/json");

    const response = await fetch(baseUrl + route, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, status, route + " returned HTTP " + response.status);
    return response;
}

async function get(route) {
    return (await call(route)).json();
}

function waitForApi(process) {
    return new Promise((resolve, reject) => {
        let startup = "";
        const timer = setTimeout(() => finish(new Error("API startup timed out.")), 30000);

        function finish(error, url) {
            clearTimeout(timer);
            process.stdout.off("data", inspect);
            process.off("exit", exited);
            process.off("error", finish);
            if (error) reject(error);
            else resolve(url);
        }

        function exited(code) {
            finish(new Error("API exited during startup with code " + code + "."));
        }

        function inspect(chunk) {
            startup += chunk;
            const match = startup.match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)/);
            if (match) finish(null, match[1]);
        }

        process.stdout.on("data", inspect);
        process.once("exit", exited);
        process.once("error", finish);
    });
}

function percentile(sorted, fraction) {
    if (sorted.length === 0) return null;
    return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1] * 10) / 10;
}

try {
    console.log("Building the API for the isolated volume test...");
    const build = spawn("dotnet", ["build", project, "--configuration", "Release", "--output", output], {
        env, stdio: "inherit", windowsHide: true,
    });
    const [buildCode] = await once(build, "exit");
    if (buildCode !== 0) throw new Error("API build failed.");

    api = spawn("dotnet", [path.join(output, "SmartX.Api.dll"), "--urls", "http://127.0.0.1:0"], {
        cwd: path.dirname(project), env, stdio: ["ignore", "pipe", "inherit"], windowsHide: true,
    });
    baseUrl = await waitForApi(api);
    api.stdout.resume();

    const session = await call("/api/session", { method: "POST", body: { key }, status: 204 });
    const sessionCookie = session.headers.get("set-cookie");
    assert.ok(sessionCookie, "Missing operator session cookie.");
    cookie = sessionCookie.split(";")[0];

    const sensors = [];
    for (let index = 0; index < sensorCount; index++) {
        const suffix = index.toString(16).padStart(2, "0").toUpperCase();
        const macAddress = "02:53:4D:58:00:" + suffix;
        const category = index % 2 === 0 ? "Environmental" : "Power Consumption";
        await (await call("/api/sensors", {
            method: "POST", status: 201,
            body: { macAddress, category, deploymentLocation: "Volume Test Facility" },
        })).json();
        sensors.push(macAddress);
    }

    const stats = "/api/telemetry/history/stats";
    const baseline = (await get(stats)).readingCount;
    const timings = [];
    const failures = [];
    let failed = 0;
    let saved = 0;
    console.log("Sending " + expected + " readings from " + sensorCount + " sensors.");
    const started = performance.now();

    for (let round = 0; round < readingsPerSensor; round++) {
        await Promise.all(sensors.map(async macAddress => {
            const start = performance.now();
            try {
                const response = await call("/api/telemetry/simulate", {
                    method: "POST", body: { sensorMacAddress: macAddress, triggerAlert: false },
                });
                const reading = await response.json();
                assert.equal(reading.sensorMacAddress, macAddress);
                assert.equal(reading.isOutOfRange, false);
                timings.push(performance.now() - start);
                saved++;
            } catch (error) {
                failed++;
                if (failures.length < 5) failures.push(error.message);
            }
        }));

        if ((round + 1) % 1000 === 0) console.log("Saved " + saved + " of " + expected + " readings.");
    }

    const seconds = Math.round((performance.now() - started) / 100) / 10;
    const recorded = (await get(stats)).readingCount - baseline;
    timings.sort((a, b) => a - b);
    console.log(JSON.stringify({
        sensors: sensorCount, attempted: expected, accepted: saved, recorded, failed,
        elapsedSeconds: seconds, p95Milliseconds: percentile(timings, 0.95), failures,
    }, null, 2));

    assert.equal(failed, 0, "Some readings failed.");
    assert.equal(recorded, expected, "The history count does not match the expected volume.");
    const latest = await get("/api/telemetry/history/latest");
    const end = new Date().toISOString();
    for (const macAddress of sensors) {
        assert.equal(latest.filter(reading => reading.sensorMacAddress === macAddress).length, 1);
        const query = new URLSearchParams({
            start: "0001-01-01T00:00:00Z", end, sensorMacAddress: macAddress,
            offset: String(readingsPerSensor - 1), limit: "2",
        });
        const history = await get("/api/telemetry/history/range?" + query);
        assert.equal(history.count, 1, macAddress + " has an unexpected reading count.");
        assert.equal(history.truncated, false);
    }
    assert.deepEqual(await get("/api/command-stream/alerts/priority-queue"), []);
    console.log("PASS: All readings were saved and every test sensor has the expected history.");
} finally {
    if (api && api.exitCode === null && api.signalCode === null && api.pid) {
        const exited = once(api, "exit");
        api.kill();
        await exited;
    }
    await rm(temporary, { recursive: true, force: true, maxRetries: 3 });
}
