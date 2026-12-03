import { useEffect, useEffectEvent, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { apiFetch } from "../api";
import { readingTone, type Reading } from "../useLatestTelemetry";
import type { DashboardAlert } from "../useSystemAlerts";
import type { Sensor } from "../App";

type SimulationReading = Reading & { alert?: DashboardAlert | null; alertCreated?: boolean };

async function simulateReading(sensorMacAddress: string, triggerAlert: boolean, signal?: AbortSignal): Promise<SimulationReading> {
    const response = await apiFetch("/api/telemetry/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sensorMacAddress, triggerAlert }),
        signal,
    });
    if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.message || "Could not simulate a reading.");
    }
    return response.json();
}

async function readStatus<T>(url: string, signal: AbortSignal): Promise<T> {
    const response = await apiFetch(url, { signal });
    if (!response.ok) throw new Error("Could not update device status.");
    return response.json();
}

type Reachability = { reachableNodes: string[]; unreachableOnlineNodes: string[] };
const cadence = 5000;

function mergeReadings(current: Record<string, Reading>, incoming: Reading[]) {
    const next = { ...current };
    for (const reading of incoming) {
        const previous = next[reading.sensorMacAddress];
        // API timestamps are UTC and carry finer precision than JavaScript Date.
        if (!previous || reading.timestamp.slice(0, -1) >= previous.timestamp.slice(0, -1)) {
            next[reading.sensorMacAddress] = reading;
        }
    }
    return next;
}

export default function TelemetryIngestion({ sensors, active, onSimulatedAlert }: {
    sensors: Sensor[];
    active: boolean;
    onSimulatedAlert: (alert: DashboardAlert, created: boolean, timestamp: string) => void;
}) {
    const [reachability, setReachability] = useState<Reachability>();
    const [deviceStates, setDeviceStates] = useState<Record<string, string>>({});
    const [selection, setSelection] = useState<string[]>([]);
    const [alertTarget, setAlertTarget] = useState("");
    const [running, setRunning] = useState(false);
    const [starting, setStarting] = useState(false);
    const [alertConfirmation, setAlertConfirmation] = useState("");
    const [alertInFlight, setAlertInFlight] = useState("");
    const [alertError, setAlertError] = useState("");
    const [error, setError] = useState("");
    const [latest, setLatest] = useState<Record<string, Reading>>({});

    const supported = sensors.filter(sensor =>
        ["environmental", "power consumption"].includes(sensor.category.toLowerCase()));
    const online = supported.filter(sensor => sensor.isOnline);
    const selectedOnline = online.filter(sensor => selection.includes(sensor.macAddress));
    const alertSensor = selectedOnline.find(sensor => sensor.macAddress === alertTarget) ?? selectedOnline[0];
    const sendingAlert = alertInFlight !== "";
    const locked = running || sendingAlert;
    const canSendAlert = running && !starting && !!alertSensor && !sendingAlert;

    const reachable = new Set(reachability?.reachableNodes);
    const unreachable = new Set(reachability?.unreachableOnlineNodes);

    useEffect(() => {
        if (!active) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;

        async function refreshStatus() {
            const [mesh, states] = await Promise.allSettled([
                readStatus<Reachability>("/api/network/reachability", controller.signal),
                readStatus<Record<string, string>>("/api/command-stream/devices/states", controller.signal),
            ]);
            if (controller.signal.aborted) return;

            setReachability(mesh.status === "fulfilled" ? mesh.value : undefined);
            setDeviceStates(states.status === "fulfilled" ? states.value : {});
            timer = setTimeout(refreshStatus, 3000);
        }

        void refreshStatus();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [active]);

    const getActiveSensors = useEffectEvent(() => selectedOnline);

    useEffect(() => {
        if (!running) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;

        async function record() {
            const targets = getActiveSensors();
            if (targets.length === 0) {
                setRunning(false);
                setStarting(false);
                setError("Simulation stopped because all selected sensors are offline.");
                return;
            }

            const started = performance.now();
            const requestSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
            const results = await Promise.allSettled(targets.map(sensor =>
                simulateReading(sensor.macAddress, false, requestSignal)));
            if (controller.signal.aborted) return;

            const readings: Reading[] = [];
            let failed = 0;
            for (const result of results) {
                if (result.status === "fulfilled") readings.push(result.value);
                else failed++;
            }
            setLatest(previous => mergeReadings(previous, readings));
            if (readings.length > 0) setStarting(false);
            setError(failed ? `${failed} of ${targets.length} sensors could not send a reading. Retrying automatically.` : "");
            timer = setTimeout(record, Math.max(0, cadence - (performance.now() - started)));
        }

        timer = setTimeout(record, 0);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [running]);

    async function sendAlertReading() {
        if (!canSendAlert || !alertSensor) return;
        setAlertError("");
        setAlertConfirmation("");
        setAlertInFlight(alertSensor.deploymentLocation || alertSensor.macAddress);
        try {
            const result = await simulateReading(alertSensor.macAddress, true, AbortSignal.timeout(10000));
            setLatest(previous => mergeReadings(previous, [result]));
            if (result.alert) onSimulatedAlert(result.alert, result.alertCreated === true, result.timestamp);
            setAlertConfirmation(`Simulated alert for ${alertSensor.deploymentLocation || alertSensor.macAddress} · ${result.metricName} ${result.value} ${result.unit}. ${result.alert && !result.alertCreated ? "This issue is already open in System Alerts." : "See System Alerts for details."}`);
        } catch (cause) {
            setAlertError(cause instanceof Error ? cause.message : "Could not simulate an alert.");
        } finally {
            setAlertInFlight("");
        }
    }

    function toggleSensor(mac: string, checked: boolean) {
        setSelection(previous => checked ? [...previous, mac] : previous.filter(address => address !== mac));
        setError("");
    }

    return (
        <section className="telemetry-card simulation-card">
            <div className="section-heading">
                <h2>Simulate sensor readings</h2>
                <p>Generate a reading every five seconds for each selected online sensor while Smart X is open. Linked power meters report 0 W while their relay is Off. Use Network to add a mesh connection for devices that need a gateway route to receive commands.</p>
            </div>

            <fieldset className="simulation-picker" disabled={locked}>
                <legend>Environmental sensors and power meters</legend>
                <div className="queue-actions">
                    <button type="button" className="secondary-button" disabled={online.length === 0}
                        onClick={() => { setSelection(online.map(sensor => sensor.macAddress)); setError(""); }}>
                        Select all online
                    </button>
                    <button type="button" className="secondary-button" disabled={selection.length === 0}
                        onClick={() => { setSelection([]); setError(""); }}>Clear selection</button>
                    <small>{selection.length} selected · {selectedOnline.length} online</small>
                </div>
                {supported.length === 0 ? <p>No environmental sensors or power meters are registered.</p> : (
                    <div className="simulation-list scroll-list">
                        {supported.map(sensor => {
                            const checked = selection.includes(sensor.macAddress);
                            const reading = latest[sensor.macAddress];
                            const state = sensor.linkedRelayMacAddress ? deviceStates[sensor.linkedRelayMacAddress] : undefined;
                            const hasRoute = sensor.isOnline && reachable.has(sensor.macAddress);
                            const needsRoute = sensor.isOnline && unreachable.has(sensor.macAddress);
                            return <label className="simulation-option" key={sensor.macAddress}>
                                <input type="checkbox" checked={checked} disabled={!sensor.isOnline && !checked}
                                    onChange={event => toggleSensor(sensor.macAddress, event.target.checked)} />
                                <span>
                                    <strong>{sensor.deploymentLocation}</strong>
                                    <small>{sensor.macAddress}</small>
                                    <span className="simulation-statuses">
                                        {sensor.category === "Power Consumption" && <span
                                            className={state === "On" ? "status-positive" : state === "Off" ? "status-negative" : undefined}>
                                            {sensor.linkedRelayMacAddress ? `Relay ${state ?? "state unknown"}` : "No linked relay"}
                                        </span>}
                                        <span className={sensor.isOnline ? "status-positive" : "status-negative"}>
                                            {sensor.isOnline ? "Online" : "Offline"}
                                        </span>
                                        {sensor.isOnline && <span className={hasRoute ? "status-positive" : needsRoute ? "status-negative" : undefined}>
                                            {hasRoute ? "Mesh connected" : needsRoute ? "Needs mesh connection" : "Mesh route unknown"}
                                        </span>}
                                    </span>
                                </span>
                                {reading && <span className={`simulation-reading ${readingTone(reading) ?? ""}`}>
                                    <strong>{reading.metricName} {reading.value} {reading.unit}</strong>
                                    <time dateTime={reading.timestamp}>{new Date(reading.timestamp).toLocaleTimeString()}</time>
                                </span>}
                            </label>;
                        })}
                    </div>
                )}
            </fieldset>

            <div className="queue-actions simulation-actions">
                <button type="button" className={running ? "secondary-button" : "primary-button"}
                    disabled={!running && selectedOnline.length === 0}
                    onClick={() => {
                        setError("");
                        setStarting(!running);
                        setRunning(!running);
                    }}>
                    {running ? "Stop simulation" : "Start simulation"}
                </button>
                {selectedOnline.length > 1 && (
                    <label className="simulation-alert-target">
                        Choose a sensor for the simulated alert
                        <select disabled={sendingAlert} value={alertSensor?.macAddress ?? ""}
                            onChange={event => setAlertTarget(event.target.value)}>
                            {selectedOnline.map(sensor => <option key={sensor.macAddress} value={sensor.macAddress}>
                                {sensor.deploymentLocation} · {sensor.macAddress}
                            </option>)}
                        </select>
                    </label>
                )}
                <button type="button" className="secondary-button simulation-alert-button" disabled={!canSendAlert}
                    onClick={() => void sendAlertReading()}>
                    <TriangleAlert size={16} aria-hidden="true" />
                    {sendingAlert ? "Sending test reading…" : "Simulate an alert"}
                </button>
                {(!running || starting) && <small>Start the simulation and wait for a reading to send a test alert.</small>}
            </div>
            <div className="simulation-feedback" role="status">
                <span className={running ? "simulation-running" : undefined}>
                    {starting ? "Starting simulation…"
                        : running ? `Simulation running · ${selectedOnline.length} online · readings every 5 seconds`
                        : "Simulation stopped"}
                </span>
                {sendingAlert && <span>Sending a test reading for {alertInFlight}…</span>}
                {alertConfirmation && <span className="simulation-confirmation">
                    <TriangleAlert size={16} aria-hidden="true" /> {alertConfirmation}
                </span>}
            </div>
            {error && <p className="error-message" role="alert">{error}</p>}
            {alertError && <p className="error-message" role="alert">{alertError}</p>}
        </section>
    );
}
