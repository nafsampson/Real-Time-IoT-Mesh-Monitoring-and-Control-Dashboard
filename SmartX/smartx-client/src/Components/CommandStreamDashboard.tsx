import ListPanel from "./ListPanel";
import { relaysAt } from "../devices";
import { apiFetch } from "../api";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Sensor } from "../App";


//-----------------------//
// Section: TypeScript Interfaces
// Summary: Defines the shape of data models used across the dashboard (sensors, commands, telemetry, alerts, and suggestions).
//-----------------------//
interface DeviceCommand {
    id: string;
    deviceMacAddress: string;
    deviceName: string;
    command: string;
    previousState: string;
    newState: string;
    createdAt: string;
    isUndone: boolean;
    isStatusChange: boolean;
}

interface DashboardAlert {
    id: string;
    sensorMacAddress: string;
    type: string;
    severity: string;
    message: string;
    createdAt: string;
}

interface SuggestedAction {
    alertId: string;
    title: string;
    reason: string;
    nextStep: string;
    context?: string | null;
    priority: string;
    deviceMacAddress?: string | null;
    createdAt: string;
}

//-----------------------//
// Section: Component State & Data Fetching Hook
// Summary: Manages dashboard state, local filters, search queries, and API synchronization hooks.
//-----------------------//
export default function CommandStreamDashboard({
    sensors, active, onSensorStatusChanged, priorityAlertsId,
}: {
    sensors: Sensor[];
    active: boolean;
    onSensorStatusChanged: () => Promise<void>;
    priorityAlertsId: string;
}) {
    const [preferredMac, setSelectedMac] = useState("");
    const [deviceStates, setDeviceStates] = useState<Record<string, string>>({});
    const [history, setHistory] = useState<DeviceCommand[]>([]);
    const [loading, setLoading] = useState(true);
    const [working, setWorking] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    const [priorityAlerts, setPriorityAlerts] =
        useState<DashboardAlert[]>([]);
    const [activeAlerts, setActiveAlerts] = useState<DashboardAlert[]>([]);
    const [alertFeedback, setAlertFeedback] = useState<{ text: string; isError: boolean }>();

    const [deviceSearch, setDeviceSearch] = useState("");
    const [suggestions, setSuggestions] = useState<SuggestedAction[]>([]);

    const [categoryFilter, setCategoryFilter] = useState("All");
    const [alertFilter, setAlertFilter] = useState("All");

    const dashboardRequest = useRef({ version: 0 });
    const loadDashboard = useCallback(async (background = false) => {
        const request = ++dashboardRequest.current.version;
        if (!background) setError("");

        try {
            const [
                historyResponse,
                alertResponse,
                activeAlertResponse,
                recommendationResponse,
                deviceStatesResponse
            ] = await Promise.all([
                apiFetch(`/api/command-stream/commands/history`),
                apiFetch(`/api/command-stream/alerts/priority-queue`),
                apiFetch(`/api/command-stream/alerts/active`),
                apiFetch(`/api/command-stream/recommendations`),
                apiFetch(`/api/command-stream/devices/states`)
            ]);

            if (
                !historyResponse.ok ||
                !alertResponse.ok ||
                !activeAlertResponse.ok ||
                !recommendationResponse.ok ||
                !deviceStatesResponse.ok
            ) {
                throw new Error(
                    "The API could not load dashboard information."
                );
            }

            const historyData: DeviceCommand[] = await historyResponse.json();
            const alertData: DashboardAlert[] = await alertResponse.json();
            const activeAlertData: DashboardAlert[] = await activeAlertResponse.json();
            const recommendationData: SuggestedAction[] =
                await recommendationResponse.json();

            const states: Record<string, string> = await deviceStatesResponse.json();
            if (request !== dashboardRequest.current.version) return;
            setDeviceStates(states);
            setHistory(historyData);
            setPriorityAlerts(alertData);
            setActiveAlerts(activeAlertData);
            setSuggestions(recommendationData);

        } catch (err) {
            if (request === dashboardRequest.current.version && !background) {
                setError(err instanceof Error ? err.message : "Unable to connect to the API.");
            }
        } finally {
            if (request === dashboardRequest.current.version) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!active) return;
        const requestTracker = dashboardRequest.current;
        let stopped = false;
        let timer: number;
        async function refresh(background: boolean) {
            await loadDashboard(background);
            if (!stopped) timer = window.setTimeout(() => void refresh(true), 3000);
        }
        timer = window.setTimeout(() => void refresh(false), 0);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            requestTracker.version++;
        };
    }, [active, loadDashboard]);

    const deviceCommands = history.filter(entry => !entry.isStatusChange);

    async function acknowledgeNextAlert(expectedAlert: DashboardAlert) {
        setWorking(true);
        setAlertFeedback(undefined);

        try {
            const response = await apiFetch(
                `/api/command-stream/alerts/${encodeURIComponent(expectedAlert.id)}/acknowledge`,
                { method: "POST" }
            );

            if (response.status === 409) {
                setAlertFeedback({ text: "The next alert changed. Review the updated queue.", isError: true });
                await loadDashboard(true);
                return;
            }
            if (!response.ok) {
                throw new Error("Could not acknowledge the next alert.");
            }

            const alert: DashboardAlert = await response.json();
            setAlertFeedback({
                text: `${alert.type} alert acknowledged for ${alert.sensorMacAddress}. The issue is still open.`,
                isError: false,
            });

            await loadDashboard(true);
        } catch (err) {
            setAlertFeedback({
                text: err instanceof Error ? err.message : "Could not acknowledge the next alert.",
                isError: true,
            });
        } finally {
            setWorking(false);
        }
    }

    async function recordDeviceSearch() {
        const query = deviceSearch.trim();

        if (!query) {
            setError("Enter a device name, MAC address or location to search.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const response = await apiFetch(
                `/api/command-stream/searches`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ query })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message ?? "Could not record the search.");
            }

            setMessage(`Search recorded: ${query}`);
            await loadDashboard();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Unable to record the search."
            );
        } finally {
            setWorking(false);
        }
    }

    const categories = [
        "All",
        ...Array.from(
            new Set(sensors.map((sensor) => sensor.category).filter(Boolean))
        )
    ];

    const activeAlertMacs = new Set(
        activeAlerts.map((alert) =>
            alert.sensorMacAddress.toLowerCase()
        )
    );
    const queuedAlertIds = new Set(priorityAlerts.map(alert => alert.id));
    const openAlerts = [...priorityAlerts, ...activeAlerts.filter(alert => !queuedAlertIds.has(alert.id))];
    const nextAlert = priorityAlerts[0];
    const nextAlertSensor = nextAlert && sensors.find(sensor =>
        sensor.macAddress.toLowerCase() === nextAlert.sensorMacAddress.toLowerCase()
    );

    const filteredSensors = sensors.filter((sensor) => {
        const matchesCategory =
            categoryFilter === "All" ||
            sensor.category === categoryFilter;

        const hasOpenAlert = activeAlertMacs.has(
            sensor.macAddress.toLowerCase()
        );

        const matchesAlert =
            alertFilter === "All" ||
            (alertFilter === "With alerts" && hasOpenAlert) ||
            (alertFilter === "Without alerts" && !hasOpenAlert);

        const query = deviceSearch.trim().toLowerCase();

        const matchesSearch =
            !query ||
            sensor.macAddress.toLowerCase().includes(query) ||
            sensor.category.toLowerCase().includes(query) ||
            sensor.deploymentLocation.toLowerCase().includes(query);

        return matchesCategory && matchesAlert && matchesSearch;
    });

    const selectedSensor = filteredSensors.find(sensor => sensor.macAddress === preferredMac) ?? filteredSensors[0];
    const selectedMac = selectedSensor?.macAddress ?? "";
    const deviceState = deviceStates[selectedMac] ?? "Unknown";
    const relayOptions = selectedSensor ? relaysAt(sensors, selectedSensor.deploymentLocation) : [];

    async function changeLinkedRelay(sensor: Sensor, relayMacAddress: string) {
        setWorking(true);
        setError("");
        setMessage("");
        try {
            const response = await apiFetch(`/api/sensors/${encodeURIComponent(sensor.macAddress)}/relay`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ linkedRelayMacAddress: relayMacAddress || null }),
            });
            if (!response.ok) {
                const data = await response.json();
                throw new Error(data.message ?? "Could not update the linked relay.");
            }
            await onSensorStatusChanged();
            setMessage(relayMacAddress ? "Relay linked to the power meter." : "Relay unlinked from the power meter.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not update the linked relay.");
        } finally {
            setWorking(false);
        }
    }

    async function toggleSensorStatus(sensor: Sensor) {
        const isOnline = !sensor.isOnline;
        setWorking(true);
        setError("");
        setMessage("");
        try {
            const address = encodeURIComponent(sensor.macAddress);
            const response = await apiFetch(`/api/sensors/${address}/status?isOnline=${isOnline}`, {
                method: "PUT",
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message ?? "Could not update sensor status.");

            await Promise.all([onSensorStatusChanged(), loadDashboard()]);
            setMessage(`${sensor.macAddress} marked ${isOnline ? "online" : "offline"}.`);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not update sensor status.");
        } finally {
            setWorking(false);
        }
    }

    async function sendCommand(command: string) {
        if (!selectedMac) {
            setError("Register a sensor before sending a command.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const response = await apiFetch(
                `/api/command-stream/commands`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        deviceMacAddress: selectedMac,
                        command
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message ?? "The command failed.");
            }

            setMessage(data.message ?? "Command executed.");
            await loadDashboard();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Unable to send the command."
            );
        } finally {
            setWorking(false);
        }
    }

    async function resolveAlert(alert: DashboardAlert) {
        setWorking(true);
        setAlertFeedback(undefined);
        try {
            const response = await apiFetch("/api/command-stream/alerts/resolve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sensorMacAddress: alert.sensorMacAddress, type: alert.type }),
            });
            const data = await response.json();
            if (!response.ok && response.status !== 404)
                throw new Error(data.message ?? "Could not resolve the alert.");

            setAlertFeedback({
                text: response.ok ? `Alert resolved for ${alert.sensorMacAddress}.` : "This alert is already resolved.",
                isError: false,
            });
            await loadDashboard(true);
        } catch (err) {
            setAlertFeedback({
                text: err instanceof Error ? err.message : "Could not resolve the alert.",
                isError: true,
            });
        } finally {
            setWorking(false);
        }
    }

    async function undoLastCommand() {
        setWorking(true);
        setError("");
        setMessage("");

        try {
            const response = await apiFetch(
                `/api/command-stream/commands/undo`,
                { method: "POST" }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message ?? "Undo failed.");
            }

            setMessage(data.message ?? "Last command undone.");
            await loadDashboard();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Unable to undo the command."
            );
        } finally {
            setWorking(false);
        }
    }

    return (
        <div className="command-dashboard">
            {loading && <p role="status">Loading command activity…</p>}

            {/* ----------------------- */}
            {/* Section: Manual Device Control */}
            {/* Summary: Provides device filtering, search tools, state inspection, and manual command dispatch/undo controls. */}
            {/* ----------------------- */}
            <section className="command-panel manual-control">
                <div className="section-heading">
                    <h2>Manual Device Control</h2>
                    <p>Commands are simulated by the backend.</p>
                </div>

                <form className="device-search" onSubmit={event => {
                    event.preventDefault();
                    if (!working) void recordDeviceSearch();
                }}>
                    <label htmlFor="device-search-input">Search devices</label>

                    <div className="device-search-row">
                        <input
                            id="device-search-input"
                            type="search"
                            placeholder="Search by category, MAC address or location..."
                            value={deviceSearch}
                            onChange={(event) => setDeviceSearch(event.target.value)}
                        />

                        <button
                            type="submit"
                            className="primary-button"
                            disabled={working || !deviceSearch.trim()}
                        >
                            Search
                        </button>
                    </div>
                </form>

                <div className="device-filters">
                    <div className="form-group">
                        <label htmlFor="category-filter">Device category</label>
                        <select
                            id="category-filter"
                            value={categoryFilter}
                            onChange={(event) => setCategoryFilter(event.target.value)}
                        >
                            {categories.map((category) => (
                                <option key={category} value={category}>
                                    {category === "All" ? "All categories" : category}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="form-group">
                        <label htmlFor="alert-filter">Alert state</label>
                        <select
                            id="alert-filter"
                            value={alertFilter}
                            onChange={(event) => setAlertFilter(event.target.value)}
                        >
                            <option value="All">All devices</option>
                            <option value="With alerts">With open alerts</option>
                            <option value="Without alerts">Without open alerts</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label htmlFor="command-device">Select device</label>
                        <select id="command-device" value={selectedMac} aria-describedby="device-filter-count"
                            onChange={event => setSelectedMac(event.target.value)}>
                            <option value="">Select a registered device</option>
                            {filteredSensors.map(sensor => (
                                <option key={sensor.macAddress} value={sensor.macAddress}>
                                    {sensor.actuatorType ?? sensor.category} — {sensor.deploymentLocation} · {sensor.macAddress}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <p className="filter-count" id="device-filter-count">
                    Showing {filteredSensors.length} of {sensors.length} devices
                </p>

                {selectedSensor && (
                    <div className="device-summary">
                        <dl className="device-summary-fields">
                            <div>
                                <dt>Location</dt>
                                <dd>{selectedSensor.deploymentLocation || "Not specified"}</dd>
                            </div>
                            <div>
                                <dt>Sensor status</dt>
                                <dd><span className={`mesh-status ${selectedSensor.isOnline ? "online" : "offline"}`}>
                                    {selectedSensor.isOnline ? "Online" : "Offline"}
                                </span></dd>
                            </div>
                            {selectedSensor.actuatorType && <div>
                                <dt>{selectedSensor.actuatorType} state</dt>
                                <dd>{deviceState}</dd>
                            </div>}
                        </dl>
                        {selectedSensor.category === "Power Consumption" && <div className="form-group">
                            <label htmlFor="command-linked-relay">Linked relay</label>
                            <select id="command-linked-relay" disabled={working}
                                value={selectedSensor.linkedRelayMacAddress ?? ""}
                                onChange={event => void changeLinkedRelay(selectedSensor, event.target.value)}>
                                <option value="">No linked relay</option>
                                {relayOptions.map(relay => <option key={relay.macAddress} value={relay.macAddress}>
                                    {relay.macAddress} · {deviceStates[relay.macAddress] ?? "State unknown"}
                                </option>)}
                            </select>
                        </div>}
                        <button type="button" className="secondary-button" disabled={working}
                            onClick={() => void toggleSensorStatus(selectedSensor)}>
                            {selectedSensor.isOnline ? "Mark offline" : "Mark online"}
                        </button>
                    </div>
                )}

                <div className="command-buttons">
                    {selectedSensor?.actuatorType === "Relay" && <>
                        <button className="primary-button" disabled={working || !selectedSensor.isOnline}
                            onClick={() => void sendCommand("on")}>Turn On</button>
                        <button className="secondary-button" disabled={working || !selectedSensor.isOnline}
                            onClick={() => void sendCommand("off")}>Turn Off</button>
                    </>}

                    {selectedSensor?.actuatorType === "Valve" && <>
                        <button className="primary-button" disabled={working || !selectedSensor.isOnline}
                            onClick={() => void sendCommand("open")}>Open</button>
                        <button className="secondary-button" disabled={working || !selectedSensor.isOnline}
                            onClick={() => void sendCommand("close")}>Close</button>
                    </>}

                    <button
                        className="undo-button"
                        disabled={working || deviceCommands.every(
                            (command) => command.isUndone
                        )}
                        onClick={() => void undoLastCommand()}
                    >
                        Undo Last Command
                    </button>
                </div>

                {message && (
                    <p className="success-message" role="status">{message}</p>
                )}

                {error && (
                    <p className="error-message" role="alert">{error}</p>
                )}

                {!loading && sensors.length === 0 && (
                    <p className="empty-state">
                        No registered sensors were found. Register one in
                        Sensor Data Ingestion first.
                    </p>
                )}
            </section>

            {/* ----------------------- */}
            <ListPanel id={priorityAlertsId} className="command-panel" title="Priority Alerts" description="Acknowledge alerts in priority order. Resolve an alert when the issue is closed." summary={openAlerts.length}>

                <div className="queue-summary alert-queue-summary">
                    <div>
                        <p><b>{priorityAlerts.length}</b> awaiting acknowledgment · <b>{openAlerts.length}</b> open</p>
                        {nextAlert && (
                            <div className="alert-next">
                                <h3>Next to acknowledge</h3>
                                <p><b>{nextAlert.severity} · {nextAlert.type}</b> — {nextAlert.message}</p>
                                <p>{nextAlertSensor && `${nextAlertSensor.deploymentLocation} · `}{nextAlert.sensorMacAddress}</p>
                            </div>
                        )}
                    </div>
                    {nextAlert && (
                        <button type="button" className="primary-button" disabled={working}
                            onClick={() => void acknowledgeNextAlert(nextAlert)}>
                            Acknowledge {nextAlert.type} alert
                        </button>
                    )}
                </div>

                {openAlerts.length === 0 ? (
                    <p className="empty-state">No open alerts.</p>
                ) : (
                    <div className="telemetry-table-wrapper" tabIndex={0} role="region" aria-label="Open alerts table">
                        <table>
                            <thead>
                                <tr>
                                    <th>Severity</th>
                                    <th>Device</th>
                                    <th>Alert</th>
                                    <th>Time</th>
                                    <th>Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {openAlerts.map((alert) => (
                                    <tr key={alert.id} id={`priority-alert-${alert.id}`} tabIndex={-1}>
                                        <td>
                                            <span className={`severity severity-${alert.severity.toLowerCase()}`}>
                                                {alert.severity}
                                            </span>
                                        </td>
                                        <td>{alert.sensorMacAddress}</td>
                                        <td>{alert.message}</td>
                                        <td>
                                            {new Date(alert.createdAt).toLocaleString()}
                                        </td>
                                        <td>
                                            <span className={`severity ${queuedAlertIds.has(alert.id)
                                                ? "alert-status-queued" : "alert-status-acknowledged"}`}>
                                                {queuedAlertIds.has(alert.id) ? "Queued" : "Acknowledged"}
                                            </span>
                                        </td>
                                        <td>
                                            <button type="button" className="secondary-button" disabled={working}
                                                aria-label={`Resolve ${alert.type} alert for ${alert.sensorMacAddress}`}
                                                onClick={() => void resolveAlert(alert)}>
                                                Resolve
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {alertFeedback && (
                    <p role={alertFeedback.isError ? "alert" : "status"}
                        className={alertFeedback.isError ? "error-message" : "success-message"}>
                        {alertFeedback.text}
                    </p>
                )}
            </ListPanel>

            <ListPanel className="command-panel" title="Suggested Actions" description="Checks you can make for open alerts." summary={suggestions.length}>

                {suggestions.length === 0 ? (
                    <p className="empty-state">
                        No open alerts need investigation.
                    </p>
                ) : (
                    <div className="suggestion-list scroll-list" tabIndex={0} role="region" aria-label="Suggestions list">
                        {suggestions.map(suggestion => (
                            <article
                                className="suggestion-card"
                                key={suggestion.alertId || `${suggestion.title}-${suggestion.deviceMacAddress}`}
                            >
                                <div className="suggestion-heading">
                                    <h3>{suggestion.title}</h3>

                                    <span
                                        className={`severity severity-${suggestion.priority.toLowerCase()}`}
                                    >
                                        {suggestion.priority}
                                    </span>
                                </div>

                                <p><b>What happened</b> {suggestion.reason}</p>
                                {suggestion.nextStep && <p><b>What to check</b> {suggestion.nextStep}</p>}
                                {suggestion.context && <p className="suggestion-device">{suggestion.context}</p>}

                                {suggestion.deviceMacAddress && (
                                    <p className="suggestion-device">
                                        Device: {suggestion.deviceMacAddress}
                                    </p>
                                )}

                                <small>
                                    Reported{" "}
                                    {new Date(suggestion.createdAt).toLocaleString()}
                                </small>
                                {suggestion.alertId && (
                                    <div className="suggestion-action">
                                        <a href={`#priority-alert-${suggestion.alertId}`}
                                            aria-label={`View alert for ${suggestion.deviceMacAddress}`}>
                                            View alert
                                        </a>
                                    </div>
                                )}
                            </article>
                        ))}
                    </div>
                )}

            </ListPanel>

            {/* ----------------------- */}
            {/* Section: Command History */}
            {/* Summary: Tracks a log of successfully executed commands and undone operations. */}
            {/* ----------------------- */}
            <ListPanel className="command-panel" title="Command History" description="Device commands and sensor online or offline changes." summary={history.length}>

                {history.length === 0 ? (
                    <p className="empty-state">
                        No device activity recorded yet.
                    </p>
                ) : (
                    <div className="telemetry-table-wrapper" tabIndex={0} role="region" aria-label="Command history entries">
                        <table>
                            <thead>
                                <tr>
                                    <th>Device</th>
                                    <th>Action</th>
                                    <th>State Change</th>
                                    <th>Date</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {history.map((command) => (
                                    <tr key={command.id}>
                                        <td>{command.deviceName}</td>
                                        <td>{command.command}</td>
                                        <td>
                                            {command.previousState} →{" "}
                                            {command.newState}
                                        </td>
                                        <td>
                                            {new Date(command.createdAt)
                                                .toLocaleString()}
                                        </td>
                                        <td>
                                            {command.isStatusChange ? "Status changed" : command.isUndone
                                                ? "Undone"
                                                : "Executed"}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

            </ListPanel>
        </div>
    );
}
