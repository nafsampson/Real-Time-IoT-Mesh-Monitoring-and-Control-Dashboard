import ListPanel from "./Components/ListPanel";
import DashboardShell, { type Module, type Theme } from "./Components/DashboardShell";
import MosaicOverview from "./Components/MosaicOverview";
import { CircleCheck, CircleMinus, Server } from "lucide-react";
import { apiFetch } from "./api";
import './App.css';
import './Mosaic.css';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import SensorRegistration from "./Components/SensorRegistration";
import MediaUpload from "./Components/MediaUpload";
import MediaList from "./Components/MediaList";
import AlertFeed, { AlertToasts } from "./Components/AlertFeed";
import { useLatestTelemetry } from "./useLatestTelemetry";
import { useSystemAlerts } from "./useSystemAlerts";
import TelemetryIngestion from "./Components/TelemetryIngestion";
import TelemetryHistory from "./Components/TelemetryHistory";
import CommandStreamDashboard from "./Components/CommandStreamDashboard";
import MeshNetworkDashboard from "./Components/MeshNetworkDashboard";

export interface Sensor {
    id: string;
    macAddress: string;
    deploymentLocation: string;
    category: string;
    isOnline: boolean;
    actuatorType?: "Relay" | "Valve" | null;
    linkedRelayMacAddress?: string | null;
}

const linkedPanels = {
    history: { module: "ingestion", id: "telemetry-history" },
    priorityAlerts: { module: "commands", id: "priority-alerts" },
} as const;
type LinkedPanel = keyof typeof linkedPanels;
const systemAlertsHash = "#system-alerts";

function moduleFromUrl(): Module {
    const view = new URLSearchParams(window.location.search).get("view");
    if (view === "ingestion" || view === "commands" || view === "network") return view;
    return window.location.hash === `#${linkedPanels.history.id}` || window.location.hash === systemAlertsHash
        ? "ingestion" : "overview";
}

function moduleUrl(module: Module, hash = "", sensor = "") {
    const url = new URL(window.location.href);
    if (module === "overview") url.searchParams.delete("view");
    else url.searchParams.set("view", module);
    if (sensor) url.searchParams.set("sensor", sensor);
    else url.searchParams.delete("sensor");
    url.hash = hash;
    return url;
}

function linkedPanelFromUrl(module: Module): LinkedPanel | undefined {
    return (Object.keys(linkedPanels) as LinkedPanel[]).find(panel => {
        const target = linkedPanels[panel];
        return target.module === module && window.location.hash === `#${target.id}`;
    });
}

function App({ onSignOut, sessionError, theme, onToggleTheme }: {
    onSignOut: () => void;
    sessionError: string;
    theme: Theme;
    onToggleTheme: () => void;
}) {
    const [sensors, setSensors] = useState<Sensor[]>([]);
    const [loading, setLoading] = useState(true);
    const [attachmentSensors, setAttachmentSensors] = useState<string[]>([]);
    const [mediaRevision, setMediaRevision] = useState(0);
    const [sensorFilter, setSensorFilter] = useState<"all" | "online" | "offline">();
    const [selectedSensor, setSelectedSensor] = useState<string>("");
    const [activeModule, setActiveModule] = useState(moduleFromUrl);
    const [historySensor, setHistorySensor] = useState(() => new URLSearchParams(window.location.search).get("sensor") ?? "");
    const systemAlerts = useSystemAlerts();
    const latestTelemetry = useLatestTelemetry(activeModule === "overview" || activeModule === "ingestion");

    const sensorRequest = useRef({ version: 0 });
    const fetchSensors = useCallback(async () => {
        const request = ++sensorRequest.current.version;
        try {
            const response = await apiFetch("/api/sensors");
            if (!response.ok) throw new Error("Could not load sensors.");
            const data: Sensor[] = await response.json();
            if (request === sensorRequest.current.version) setSensors(data);
        } catch (error) {
            if (request === sensorRequest.current.version) console.error(error);
        } finally {
            if (request === sensorRequest.current.version) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const requestTracker = sensorRequest.current;
        let stopped = false;
        let timer: number;
        async function refresh() {
            await fetchSensors();
            if (!stopped) timer = window.setTimeout(() => void refresh(), 3000);
        }
        timer = window.setTimeout(() => void refresh(), 0);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            requestTracker.version++;
        };
    }, [fetchSensors]);

    useEffect(() => {
        const syncModule = () => {
            setActiveModule(moduleFromUrl());
            setHistorySensor(new URLSearchParams(window.location.search).get("sensor") ?? "");
        };
        window.addEventListener("popstate", syncModule);
        return () => window.removeEventListener("popstate", syncModule);
    }, []);

    useEffect(() => {
        const target = linkedPanelFromUrl(activeModule);
        if (!target) return;

        const frame = window.requestAnimationFrame(() => {
            const panel = document.getElementById(linkedPanels[target].id);
            panel?.scrollIntoView({ block: "start" });
            panel?.querySelector<HTMLElement>(".list-panel-title")?.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [activeModule]);

    function openModule(module: Module, hash = "", sensor = "") {
        if (module === activeModule && !hash) return;
        window.history.pushState(null, "", moduleUrl(module, hash, sensor));
        setHistorySensor(sensor);
        setActiveModule(module);
        void fetchSensors();
    }

    function viewSystemAlerts() {
        if (activeModule !== "ingestion" || window.location.hash !== systemAlertsHash) {
            openModule("ingestion", systemAlertsHash);
        }
        window.requestAnimationFrame(() => {
            const feed = document.getElementById(systemAlertsHash.slice(1));
            feed?.scrollIntoView({ block: "start" });
            feed?.focus({ preventScroll: true });
        });
    }

    function openLinkedPanel(event: MouseEvent<HTMLAnchorElement>, panel: LinkedPanel, sensor: string) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        const target = linkedPanels[panel];
        openModule(target.module, target.id, sensor);
    }

    function panelLink(panel: LinkedPanel, label: string, sensor = "") {
        const target = linkedPanels[panel];
        return <a href={moduleUrl(target.module, target.id, sensor).href}
            onClick={event => openLinkedPanel(event, panel, sensor)}>{label}</a>;
    }

    useEffect(() => {
        const controller = new AbortController();
        apiFetch("/api/media/catalog/sensors", { signal: controller.signal })
            .then(response => response.ok ? response.json() : Promise.reject(new Error("Could not load attachment sensors.")))
            .then(setAttachmentSensors)
            .catch(error => {
                if (!controller.signal.aborted) console.error(error);
            });
        return () => controller.abort();
    }, [mediaRevision]);

    const sensorAddresses = Array.from(new Map(
        [...attachmentSensors, ...sensors.map(sensor => sensor.macAddress)]
            .map(address => [address.toUpperCase(), address] as const)
    ).values());

    const onlineSensors = sensors.filter((sensor) => sensor.isOnline).length;
    const offlineSensors = sensors.length - onlineSensors;
    const sensorCounts = [
        { id: "all", label: "Total sensors", count: sensors.length, icon: Server },
        { id: "online", label: "Online", count: onlineSensors, icon: CircleCheck },
        { id: "offline", label: "Offline", count: offlineSensors, icon: CircleMinus },
    ] as const;
    const selectedCount = sensorCounts.find(item => item.id === sensorFilter);
    const listedSensors = sensors.filter(sensor => sensorFilter === "all" || sensor.isOnline === (sensorFilter === "online"));
    const sensorLocations = new Map(sensors.map(sensor => [sensor.macAddress.toLowerCase(), sensor.deploymentLocation]));

    const sensorInventory = selectedCount && (
        <ListPanel className="sensor-inventory telemetry-card"
            title={sensorFilter === "all" ? "All sensors" : `${selectedCount.label} sensors`}
            summary={loading ? undefined : listedSensors.length}>
            <div className="sensor-inventory-actions">
                <button type="button" className="secondary-button" onClick={() => {
                    document.querySelector<HTMLButtonElement>('.sensor-overview button[aria-pressed="true"]')?.focus();
                    setSensorFilter(undefined);
                }}>Close list</button>
            </div>
            {loading ? <p role="status">Loading sensors…</p> : listedSensors.length === 0
                ? <p>No {sensorFilter === "all" ? "registered" : sensorFilter} sensors.</p>
                : <div className="telemetry-table-wrapper" tabIndex={0} role="region" aria-label="Sensor inventory">
                    <table>
                        <thead><tr><th>MAC address</th><th>Location</th><th>Device type</th><th>Status</th></tr></thead>
                        <tbody>{listedSensors.map(sensor => <tr key={sensor.macAddress}>
                            <td>{sensor.macAddress}</td>
                            <td>{sensor.deploymentLocation}</td>
                            <td>{sensor.actuatorType ?? sensor.category}</td>
                            <td><span className={`mesh-status ${sensor.isOnline ? "online" : "offline"}`}>
                                {sensor.isOnline ? "Online" : "Offline"}
                            </span></td>
                        </tr>)}</tbody>
                    </table>
                </div>}
        </ListPanel>
    );

    return (
        <DashboardShell activeModule={activeModule} onNavigate={openModule} theme={theme}
            onToggleTheme={onToggleTheme} onSignOut={onSignOut}>
            {sessionError && <p className="error-message" role="alert">{sessionError}</p>}

            <section className="overview sensor-overview" aria-labelledby="sensor-overview-title" aria-busy={loading}>
                <h2 id="sensor-overview-title">Sensor overview</h2>
                <div className="stats-grid">
                    {sensorCounts.map(({ id, label, count, icon: Icon }) => (
                        <button key={id} type="button" className={`stat-card ${id}`}
                            aria-pressed={sensorFilter === id}
                            onClick={() => setSensorFilter(id)}>
                            <span className="sensor-count-label">{label} <Icon size={17} aria-hidden="true" /></span>
                            <span className="sensor-count-value">{loading ? "—" : count}</span>
                        </button>
                    ))}
                </div>
            </section>

            {activeModule !== "overview" && sensorInventory}

            {activeModule === "overview" && (
                <MosaicOverview sensors={sensors} loadingSensors={loading} theme={theme}
                    latestTelemetry={latestTelemetry} sensorInventory={sensorInventory}
                    sensorHistoryLink={sensor => panelLink("history", "Full history", sensor)}
                    historyLink={panelLink("history", "View telemetry history")}
                    onOpenCommands={() => openModule("commands")} />
            )}

            <div className="ingestion-page" hidden={activeModule !== "ingestion"}>
                <AlertFeed alerts={systemAlerts.alerts} loadError={systemAlerts.loadError} locations={sensorLocations}
                    priorityAlertsLink={panelLink("priorityAlerts", "View priority alerts")} />

                <SensorRegistration sensors={sensors} onSensorRegistered={fetchSensors} />

                <TelemetryIngestion sensors={sensors} active={activeModule === "ingestion"}
                    onSimulatedAlert={systemAlerts.notifySimulation} />

                <TelemetryHistory active={activeModule === "ingestion"} id={linkedPanels.history.id}
                    sensors={sensors} latestTelemetry={latestTelemetry} sensorMacAddress={historySensor}
                    onSelectSensor={sensor => openModule("ingestion", linkedPanels.history.id, sensor)} />

                <MediaUpload
                    sensors={sensors}
                    onUploaded={() => setMediaRevision(revision => revision + 1)}
                />

                <ListPanel className="media-selector" title="Sensor Attachments">

                    <label className="attachment-sensor">
                        Sensor
                    <select
                        value={selectedSensor}
                        onChange={(event) =>
                            setSelectedSensor(event.target.value)
                        }
                    >
                        <option value="">
                            Select a sensor
                        </option>

                        {sensorAddresses.map(address => (
                            <option key={address} value={address}>{address}</option>
                        ))}
                    </select>
                    </label>

                    <MediaList key={selectedSensor + ":" + mediaRevision} sensorMacAddress={selectedSensor} />
                </ListPanel>
            </div>

            <div
                className="command-stream-page"
                hidden={activeModule !== "commands"}
            >
                <CommandStreamDashboard sensors={sensors} active={activeModule === "commands"}
                    onSensorStatusChanged={fetchSensors} priorityAlertsId={linkedPanels.priorityAlerts.id} />
            </div>

            <div className="network-topology-page" hidden={activeModule !== "network"}>
                <MeshNetworkDashboard active={activeModule === "network"} />
            </div>
            <AlertToasts notifications={systemAlerts.notifications} locations={sensorLocations}
                dismiss={systemAlerts.dismiss} view={viewSystemAlerts} />
        </DashboardShell>
    );
}

export default App;
