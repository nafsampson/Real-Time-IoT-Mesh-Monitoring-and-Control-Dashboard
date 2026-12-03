import { useEffect, useRef, useState, type ReactNode } from "react";
import { BarController, BarElement, CategoryScale, Chart, Filler, LineController, LineElement, LinearScale, PointElement, Tooltip } from "chart.js";
import { Activity, Bell, ChartNoAxesColumnIncreasing, CircleDot } from "lucide-react";
import type { Sensor } from "../App";
import { readingTime, type Reading, type useLatestTelemetry } from "../useLatestTelemetry";
import { apiFetch } from "../api";
import type { Theme } from "./DashboardShell";

Chart.register(BarController, BarElement, CategoryScale, Filler, LineController, LineElement, LinearScale, PointElement, Tooltip);

const hour = 3_600_000;
const dataLimit = 500;
const periods = {
    day: { label: "24 hours", step: 2 * hour, buckets: 12 },
    week: { label: "7 days", step: 24 * hour, buckets: 7 },
} as const;
type Period = keyof typeof periods;

interface Alert {
    id: string;
    type: string;
    sensorMacAddress: string;
    severity: string;
    createdAt: string;
}

interface Snapshot {
    readings: Reading[];
    alerts: Alert[];
    truncated: boolean;
    labels: string[];
    counts: number[];
    reporting: number[];
    raised: number[];
}

function binActivity(readings: Reading[], alerts: Alert[], start: number, end: number, period: Period) {
    const { buckets, step } = periods[period];
    const formatter = new Intl.DateTimeFormat(undefined, period === "day" ? { hour: "numeric" } : { weekday: "short" });
    const labels = Array.from({ length: buckets }, (_, index) => formatter.format(start + index * step));
    const counts = Array<number>(buckets).fill(0);
    const reporters = Array.from({ length: buckets }, () => new Set<string>());
    const raised = Array<number>(buckets).fill(0);
    function bucket(value: string) {
        const time = Date.parse(value);
        if (!Number.isFinite(time) || time < start || time > end) return -1;
        return Math.min(Math.floor((time - start) / step), buckets - 1);
    }
    for (const reading of readings) {
        const index = bucket(reading.timestamp);
        if (index < 0) continue;
        counts[index]++;
        reporters[index].add(reading.sensorMacAddress);
    }
    for (const alert of alerts) {
        const index = bucket(alert.createdAt);
        if (index >= 0) raised[index]++;
    }
    return { labels, counts, reporting: reporters.map(sensors => sensors.size), raised };
}

function OverviewChart({ labels, values, theme, variant, label, accessibleLabel, cyan = false }: {
    labels: string[];
    values: number[];
    theme: Theme;
    variant: "bar" | "line" | "sparkline";
    label: string;
    accessibleLabel?: string;
    cyan?: boolean;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (!canvas.current) return;
        const dark = theme === "dark";
        const mini = variant === "sparkline";
        const color = cyan ? (dark ? "#7dd3fc" : "#38a2e4") : (dark ? "#b7acff" : "#755ff8");
        const tickColor = dark ? "#c2c7d2" : "#586274";
        const chart = new Chart(canvas.current, {
            type: variant === "bar" ? "bar" : "line",
            data: {
                labels,
                datasets: [{
                    label,
                    data: values,
                    ...(variant === "bar" ? { backgroundColor: color, borderRadius: 4, maxBarThickness: 24 } : {
                        borderColor: color, backgroundColor: color + "24", fill: true, borderWidth: mini ? 1.7 : 2,
                        pointRadius: 0, pointHitRadius: 8, tension: 0.2,
                    }),
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                plugins: { tooltip: { enabled: !mini, displayColors: false } },
                scales: {
                    x: { display: !mini, grid: { display: false }, ticks: { color: tickColor, maxRotation: 0 } },
                    y: { display: !mini, min: 0, suggestedMax: 3, ticks: { precision: 0, color: tickColor },
                        grid: { color: dark ? "#353d4c" : "#e5e7eb" } },
                },
            },
        });
        return () => chart.destroy();
    }, [labels, values, theme, variant, label, cyan]);

    return (
        <div className={variant === "sparkline" ? "mosaic-sparkline" : "mosaic-chart"}>
            <canvas ref={canvas} role={accessibleLabel ? "img" : undefined} aria-label={accessibleLabel}
                aria-hidden={accessibleLabel ? undefined : true} />
        </div>
    );
}

const severityRank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export default function MosaicOverview({
    sensors, loadingSensors, theme, historyLink, latestTelemetry, sensorHistoryLink, onOpenCommands, sensorInventory,
}: {
    sensors: Sensor[];
    loadingSensors: boolean;
    theme: Theme;
    historyLink: ReactNode;
    sensorInventory: ReactNode;
    latestTelemetry: ReturnType<typeof useLatestTelemetry>;
    sensorHistoryLink: (sensor: string) => ReactNode;
    onOpenCommands: () => void;
}) {
    const [period, setPeriod] = useState<Period>("day");
    const [snapshot, setSnapshot] = useState<Snapshot>();
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        const { buckets, step } = periods[period];
        let timer: ReturnType<typeof setTimeout>;

        async function refresh() {
            const end = Date.now();
            const start = end - buckets * step;
            const query = new URLSearchParams({
                start: new Date(start).toISOString(), end: new Date(end).toISOString(), limit: String(dataLimit),
            });

            try {
                const [historyResponse, alertsResponse] = await Promise.all([
                    apiFetch(`/api/telemetry/history/range?${query}`, { signal: controller.signal }),
                    apiFetch("/api/command-stream/alerts/active", { signal: controller.signal }),
                ]);
                if (!historyResponse.ok || !alertsResponse.ok) throw new Error();
                const history: Pick<Snapshot, "readings" | "truncated"> = await historyResponse.json();
                const alerts: Alert[] = await alertsResponse.json();
                if (controller.signal.aborted) return;

                setSnapshot({ ...history, alerts, ...binActivity(history.readings, alerts, start, end, period) });
                setError("");
            } catch {
                if (!controller.signal.aborted) setError("Could not update the overview. Retrying automatically.");
            } finally {
                if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
            }
        }

        void refresh();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [period]);

    const online = sensors.filter(sensor => sensor.isOnline).length;
    const offline = sensors.length - online;
    const availability = sensors.length ? Math.round(online / sensors.length * 100) : null;
    const alerts = [...(snapshot?.alerts ?? [])].sort((a, b) =>
        (severityRank[a.severity.toLowerCase()] ?? 4) - (severityRank[b.severity.toLowerCase()] ?? 4)
        || Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const latestBySensor = new Map<string, Reading>();
    for (const reading of latestTelemetry.readings ?? []) {
        const previous = latestBySensor.get(reading.sensorMacAddress);
        if (!previous || Date.parse(reading.timestamp) > Date.parse(previous.timestamp)) {
            latestBySensor.set(reading.sensorMacAddress, reading);
        }
    }
    const latest = [...latestBySensor.values()];
    const sensorNames = new Map(sensors.map(sensor => [sensor.macAddress, sensor.deploymentLocation]));
    const reportingTotal = snapshot && new Set(snapshot.readings.map(reading => reading.sensorMacAddress)).size;
    const kpis = [
        { name: "Telemetry readings", value: snapshot ? `${snapshot.readings.length}${snapshot.truncated ? "+" : ""}` : "—",
            detail: `Last ${periods[period].label}`, values: snapshot?.counts ?? [] },
        { name: "Reporting sensors", value: reportingTotal ?? "—", detail: snapshot?.truncated ? "In the latest 500 readings" : `Last ${periods[period].label}`,
            values: snapshot?.reporting ?? [], cyan: true },
        { name: "Open alerts", value: snapshot ? alerts.length : "—", detail: "Currently open", values: snapshot?.raised ?? [] },
    ];

    return (
        <div className="mosaic-overview">
            {error && <p className="error-message mosaic-overview-error" role="alert">{error}</p>}
            <div className="mosaic-overview-tools">
                <div className="mosaic-periods" role="group" aria-label="Telemetry activity time range">
                    {(Object.keys(periods) as Period[]).map(key => (
                        <button key={key} type="button" aria-pressed={period === key} onClick={() => {
                            if (key === period) return;
                            setSnapshot(undefined);
                            setError("");
                            setPeriod(key);
                        }}>{periods[key].label}</button>
                    ))}
                </div>
            </div>
            {sensorInventory && <div className="mosaic-overview-inventory">{sensorInventory}</div>}
            {kpis.map(kpi => (
                <section className="mosaic-card mosaic-kpi" key={kpi.name}>
                    <h2>{kpi.name}</h2>
                    <p className="mosaic-muted">{kpi.detail}</p>
                    <strong className="mosaic-metric">{kpi.value}</strong>
                    {snapshot && <OverviewChart labels={snapshot.labels} values={kpi.values}
                        theme={theme} variant="sparkline" label={kpi.name} cyan={kpi.cyan} />}
                </section>
            ))}
            <section className="mosaic-card mosaic-activity" aria-labelledby="mosaic-activity-title">
                <header className="mosaic-card-header">
                    <h2 id="mosaic-activity-title"><ChartNoAxesColumnIncreasing size={17} aria-hidden="true" /> Telemetry activity</h2>
                </header>
                <div className="mosaic-card-body">
                    {snapshot ? (
                        <>
                            <OverviewChart labels={snapshot.labels} values={snapshot.counts} variant="bar"
                                theme={theme} label="Readings"
                                accessibleLabel={`Bar chart of ${snapshot.readings.length} telemetry readings in the last ${periods[period].label}`} />
                            {snapshot.truncated && <p className="mosaic-muted">Chart shows the latest {dataLimit} readings in this range.</p>}
                        </>
                    ) : <p className="mosaic-placeholder">{error ? "Waiting for telemetry." : "Loading telemetry…"}</p>}
                    {!snapshot?.readings.length && snapshot && <p className="mosaic-muted">No readings in this time range.</p>}
                </div>
            </section>

            <section className="mosaic-card mosaic-reporting" aria-labelledby="mosaic-reporting-title">
                <header className="mosaic-card-header">
                    <h2 id="mosaic-reporting-title"><Activity size={17} aria-hidden="true" /> Reporting over time</h2>
                </header>
                <div className="mosaic-card-body">
                    {snapshot ? <OverviewChart labels={snapshot.labels} values={snapshot.reporting} variant="line"
                        theme={theme} label="Reporting sensors" accessibleLabel="Line chart of sensors reporting over time" cyan />
                        : <p className="mosaic-placeholder">Waiting for readings…</p>}
                </div>
            </section>

            <section className="mosaic-card mosaic-availability" aria-labelledby="mosaic-availability-title">
                <header className="mosaic-card-header">
                    <h2 id="mosaic-availability-title"><CircleDot size={17} aria-hidden="true" /> Sensor availability</h2>
                </header>
                <div className="mosaic-card-body">
                    <div className="mosaic-donut">
                        <div className="mosaic-donut-ring" aria-hidden="true" style={{
                            background: availability === null ? undefined :
                                `conic-gradient(var(--mosaic-series) ${availability}%, var(--mosaic-ring-rest) 0)`,
                        }} />
                        <div className="mosaic-donut-center">
                            <strong>{loadingSensors || availability === null ? "—" : `${availability}%`}</strong>
                            <span>Online</span>
                        </div>
                    </div>
                    <div className="mosaic-availability-key">
                        <span><i className="mosaic-key-online" /> {loadingSensors ? "—" : online} online</span>
                        <span><i /> {loadingSensors ? "—" : offline} offline</span>
                    </div>
                </div>
            </section>

            <section className="mosaic-card mosaic-recent" aria-labelledby="mosaic-recent-title">
                <header className="mosaic-card-header">
                    <h2 id="mosaic-recent-title"><Activity size={17} aria-hidden="true" /> Latest readings</h2>
                    {historyLink}
                </header>
                <div className="mosaic-card-body">
                    {latest.length ? (
                        <ul className="mosaic-list scroll-list" tabIndex={0} aria-label="Latest sensor readings">
                            {latest.map(reading => (
                                <li key={reading.sensorMacAddress}>
                                    <div><strong>{reading.metricName}</strong>
                                        <small>{sensorNames.get(reading.sensorMacAddress) ?? reading.sensorMacAddress}</small></div>
                                    <div className="mosaic-reading-value">
                                        <strong>{reading.value} {reading.unit}</strong>
                                        <time dateTime={reading.timestamp}>{readingTime.format(new Date(reading.timestamp))}</time>
                                        {sensorHistoryLink(reading.sensorMacAddress)}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : <p className="mosaic-muted">{latestTelemetry.readings ? "No readings yet." : "Waiting for telemetry…"}</p>}
                    {latestTelemetry.error && <p className="error-message" role="alert">Could not update latest readings. Retrying automatically.</p>}
                </div>
            </section>

            <section className="mosaic-card mosaic-alerts" aria-labelledby="mosaic-alerts-title">
                <header className="mosaic-card-header">
                    <h2 id="mosaic-alerts-title"><Bell size={17} aria-hidden="true" /> Alert details <span className="list-panel-count">{snapshot ? alerts.length : "—"}</span></h2>
                    <button type="button" className="mosaic-link-button" onClick={onOpenCommands}>View commands</button>
                </header>
                <div className="mosaic-card-body">
                    {alerts.length ? (
                        <ul className="mosaic-list">
                            {alerts.slice(0, 5).map(alert => (
                                <li key={alert.id}>
                                    <div><strong>{alert.type}</strong>
                                        <small>{sensorNames.get(alert.sensorMacAddress) ?? alert.sensorMacAddress}</small></div>
                                    <span className={`severity severity-${alert.severity.toLowerCase()}`}>{alert.severity}</span>
                                </li>
                            ))}
                        </ul>
                    ) : <p className="mosaic-muted">{snapshot ? "No open alerts." : "Waiting for alerts…"}</p>}
                </div>
            </section>
        </div>
    );
}
