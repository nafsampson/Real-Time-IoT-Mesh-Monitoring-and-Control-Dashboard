# Smart X
[![Build & Smoke Test](https://github.com/nafsampson/Real-Time-IoT-Mesh-Monitoring-and-Control-Dashboard/actions/workflows/build-and-smoke-test.yml/badge.svg?branch=main)](https://github.com/nafsampson/Real-Time-IoT-Mesh-Monitoring-and-Control-Dashboard/actions/workflows/build-and-smoke-test.yml)

![ASP.NET Core .NET 10](https://img.shields.io/badge/ASP.NET_Core-.NET_10-512BD4?logo=dotnet&logoColor=white)
![React](https://img.shields.io/badge/Frontend-React-087EA4?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6?logo=typescript&logoColor=white)
[![Load test — 345,600 readings saved](https://img.shields.io/badge/Load_test-345%2C600_readings_saved-238636)](#reproduce-the-accelerated-volume-test)

![Gateway Overview with seven days of telemetry activity](docs/screenshots/overview-7-days.png)

Smart X is an IoT device and network management platform that simulates a gateway, sensors, and actuators. Operators can watch live telemetry, investigate alerts, control equipment, and inspect the mesh routes that deliver commands.

## What you can do

- **Monitor devices.** Overview shows telemetry activity, reporting sensors, availability, and open alerts. Click a sensor count to see the devices behind it.
- **Simulate telemetry.** Start several environmental sensors and power meters from one browser tab. Each selected online sensor sends a reading about every five seconds. Send a test alert while the simulation runs to see how Smart X handles a brief threshold crossing.
- **Investigate readings and alerts.** Latest readings update in place. Open **Full history** to filter a sensor’s readings by time. System Alerts records events and shows notifications, while Priority Alerts supports acknowledgement and resolution.
- **Control equipment.** Relays support On and Off. Valves support Open and Close. A power meter can link to a relay at the same facility and reports 0 W while that relay is Off. Command History tracks operating commands and connectivity changes.
- **Manage the mesh.** Check which devices the gateway can reach, find the shortest-hop route, edit connections, and view the minimum spanning tree by link power cost. Actuator commands require an active route.
- **Attach files.** Store photos, configuration files, and logs against a registered sensor. The API encrypts uploaded attachments.

## Preview

<details>
<summary>Overview and device inventory</summary>

![Gateway Overview in dark mode with 24-hour telemetry charts](docs/screenshots/overview-24-hours-dark.png)

![Device inventory opened from the Overview totals](docs/screenshots/overview-device-inventory.png)

![Sensor availability and latest readings](docs/screenshots/overview-availability-and-latest.png)

![Overview with current alert details](docs/screenshots/overview-alert-details.png)

</details>

<details>
<summary>Ingestion, simulation, telemetry history, and attachments</summary>

![System Alerts on the Ingestion page](docs/screenshots/ingestion-system-alerts.png)

![Device registration form](docs/screenshots/ingestion-device-registration.png)

![Multi-sensor simulation picker](docs/screenshots/ingestion-simulation-picker.png)

![Simulated temperature alert with a popup notification](docs/screenshots/ingestion-simulated-alert-popup.png)

![Latest telemetry readings with threshold-based colors](docs/screenshots/telemetry-latest-readings.png)

![Filtered telemetry history for one sensor](docs/screenshots/telemetry-full-history.png)

![Sensor media upload and attachments](docs/screenshots/ingestion-sensor-attachments.png)

</details>

<details>
<summary>Device commands and priority alerts</summary>

![Manual device control and device filters](docs/screenshots/commands-device-control.png)

![Priority alerts and acknowledgement controls](docs/screenshots/commands-priority-alerts.png)

![Suggested actions for open alerts](docs/screenshots/commands-suggested-actions.png)

![Valve controls with a connection-restored notification](docs/screenshots/commands-valve-control.png)

![Operating and connection changes in Command History](docs/screenshots/commands-history.png)

</details>

<details>
<summary>Mesh topology, routing, and reachability</summary>

![Network topology map with gateway and mesh links](docs/screenshots/network-topology.png)

![Route finder and reachability groups](docs/screenshots/network-route-and-reachability.png)

![Minimum spanning tree and power costs](docs/screenshots/network-minimum-spanning-tree.png)

![Mesh connection setup and management](docs/screenshots/network-mesh-connections.png)

![Network node inventory and connection status](docs/screenshots/network-node-inventory.png)

</details>

## Architecture

| Area | Implementation |
| --- | --- |
| Frontend | React, TypeScript, Vite, and Chart.js |
| API | ASP.NET Core on .NET 10 with operator cookie authentication |
| Telemetry | An AVL tree supports time-range queries and a latest-reading index feeds the live views |
| Alerts and commands | A priority queue orders alerts and a stack supports undo for operating commands |
| Mesh | Breadth-first search finds shortest-hop routes. Prim’s algorithm builds the minimum spanning tree. |
| Attachments | AES-GCM encryption with local file storage |

## Measured demo capacity

| Local test | Readings saved | Result |
| --- | ---: | --- |
| 10 sensors, one reading every five seconds for about one minute | 120 / 120 | No failed readings |
| 20 sensors, one reading every five seconds for about one minute | 240 / 240 | No failed readings |
| Accelerated one-day reading volume for 20 sensors | 345,600 / 345,600 | 4 min 40 sec elapsed, 21 ms p95 API request latency |

The accelerated test peaked at about 247 MiB of sampled API private memory. The last recorded checkpoint of a separate paced run was at roughly 55 minutes, with 13,199 of 13,200 readings saved and one failed request. A full 24-hour real-time result was not verified.

Smart X is a simulator. Device registrations, command state, and telemetry history are held in memory and reset when the API restarts. Uploaded attachments use separate local storage.

## Run locally on Windows

Install the .NET 10 SDK and a Node.js version supported by the Vite version in the client. Run the following from the repository root.

### 1. Configure and start the API

If you already configured the operator and encryption secrets for this project, skip the key generation and reuse your existing keys. Keep the encryption key stable if you want to reopen previously uploaded files.

~~~powershell
cd .\SmartX\SmartX.Api

$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$operatorKey = [BitConverter]::ToString($bytes).Replace("-", "")
$rng.GetBytes($bytes)
$encryptionKey = [BitConverter]::ToString($bytes).Replace("-", "")
$rng.Dispose()

dotnet user-secrets set "Access:OperatorKey" $operatorKey
dotnet user-secrets set "FileEncryption:Key" $encryptionKey
# Save the operator key securely before closing this terminal.
$operatorKey

dotnet run --launch-profile http
~~~

The API listens at **http://localhost:5048**.

### 2. Start the frontend

Open a second PowerShell terminal at the repository root.

~~~powershell
cd .\SmartX\smartx-client
npm.cmd ci
npm.cmd run dev
~~~

Open the Local URL printed by Vite, typically **http://localhost:5173**, and sign in with your operator key.

### 3. Seed demo readings

The API starts with ten demo devices. Run the script once per fresh API instance to create 32 sample readings across seven online measurement sensors. The readings are spread across the 24-hour and 7-day chart ranges.

~~~powershell
$api = "http://localhost:5048"
$headers = @{ "X-SmartX-Request" = "1" }
$secureKey = Read-Host "Smart X operator key" -AsSecureString
$key = [System.Net.NetworkCredential]::new("", $secureKey).Password

Invoke-RestMethod -Uri "$api/api/session" -Method Post `
  -Headers $headers -ContentType "application/json" `
  -Body (@{ key = $key } | ConvertTo-Json -Compress) `
  -SessionVariable smartxSession -ErrorAction Stop

Remove-Variable key, secureKey

Invoke-RestMethod -Uri "$api/api/telemetry/seed" -Method Post `
  -Headers $headers -WebSession $smartxSession `
  -ContentType "application/json" -Body '{"count":12}' -ErrorAction Stop

Invoke-RestMethod -Uri "$api/api/command-stream/seed" -Method Post `
  -Headers $headers -WebSession $smartxSession `
  -ContentType "application/json" -Body '{"count":20}' -ErrorAction Stop
~~~

To see device control affect telemetry, start simulating the Johannesburg power meter. In **Commands**, select the Johannesburg relay and turn it Off. The meter reports 0 W on its next reading. Undo restores the prior relay state and power readings resume.

## Reproduce the accelerated volume test

Run this from the repository root. It builds and starts its own API on a temporary loopback port, uses disposable credentials and storage, and shuts down when the test finishes. An existing Smart X session and seed data are not required.

~~~powershell
# Quick smoke test with 100 readings
node .\tests\load\telemetry-volume.mjs --readings-per-sensor 5

# Full accelerated test with 345,600 readings
node .\tests\load\telemetry-volume.mjs
~~~

Use `--sensors` and `--readings-per-sensor` to change the load. The script checks the total history count, the expected history for every test sensor, the latest-reading index, and the absence of alerts during routine simulation. It also reports elapsed time, p95 API latency, and failed requests. This is a volume test. It sends readings in batches without waiting five seconds between them.


## Continuous integration

**Build & Smoke Test** runs on pushes and pull requests targeting main. It installs, lints, and builds the frontend, then builds the API and verifies 100 simulated telemetry readings. The test uses temporary credentials and storage.

To run it manually, open [Build & Smoke Test](https://github.com/nafsampson/Real-Time-IoT-Mesh-Monitoring-and-Control-Dashboard/actions/workflows/build-and-smoke-test.yml) in GitHub Actions, choose **Run workflow**, and select **main**.


## Design reference

The dashboard layout and palette draw on [Mosaic Lite by Cruip](https://github.com/cruip/tailwind-dashboard-template).
