import ListPanel from "./ListPanel";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { apiFetch } from "../api";
import type { Sensor } from "../App";
import { readingTime, readingTone, type Reading, type useLatestTelemetry } from "../useLatestTelemetry";

type Bounds = { start: Date; end: Date };
type History = { readings: Reading[]; truncated: boolean; offset: number };
type Fields = { date: string; time: string };
type Draft = { start: Fields; end: Fields };

const minute = 60_000;
const day = 24 * 60 * minute;
const pageSize = 50;
const presets = [
    { id: "hour", label: "Last hour", duration: 60 * minute },
    { id: "today", label: "Today", duration: null },
    { id: "day", label: "Last 24 hours", duration: day },
    { id: "week", label: "Last 7 days", duration: 7 * day },
] as const;
type Filter = typeof presets[number] | { id: "all" } | { id: "custom"; bounds: Bounds };
const allTime = { id: "all" } as const;
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function resolveRange(filter: Filter): Bounds {
    if (filter.id === "custom") return filter.bounds;

    const end = new Date();
    if (filter.id === "all") return { start: new Date("0001-01-01T00:00:00Z"), end };
    const start = new Date(end.getTime() - (filter.duration ?? 0));
    if (filter.duration === null) start.setHours(0, 0, 0, 0);
    return { start, end };
}

function localFields(date: Date): Fields {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * minute);
    const [datePart, time] = local.toISOString().slice(0, 16).split("T");
    return { date: datePart, time };
}

function parseBoundary(fields: Fields, end: boolean) {
    const time = fields.time || (end ? "23:59" : "00:00");
    const date = new Date(`${fields.date}T${time}:${end ? "59.999" : "00"}`);
    if (!Number.isFinite(date.getTime())) return null;

    const local = localFields(date);
    return local.date === fields.date && local.time === time ? date : null;
}

export default function TelemetryHistory({
    active, id, sensors, latestTelemetry, sensorMacAddress, onSelectSensor,
}: {
    active: boolean;
    id: string;
    sensors: Sensor[];
    latestTelemetry: ReturnType<typeof useLatestTelemetry>;
    sensorMacAddress: string;
    onSelectSensor: (sensor: string) => void;
}) {
    const sensorSelect = useRef<HTMLSelectElement>(null);
    const locations = new Map(sensors.map(sensor => [sensor.macAddress, sensor.deploymentLocation]));
    const sensorOptions = [...new Set([...locations.keys(),
        ...(latestTelemetry.readings ?? []).map(reading => reading.sensorMacAddress),
        ...(sensorMacAddress ? [sensorMacAddress] : []),
    ])].sort((a, b) => a.localeCompare(b));
    return (
        <ListPanel id={id} className="telemetry-card" title="Telemetry History">
            <div className="history-filter-header">
                <label className="form-group">
                    Sensor
                    <select ref={sensorSelect} value={sensorMacAddress} onChange={event => onSelectSensor(event.target.value)}>
                        <option value="">Latest readings from all sensors</option>
                        {sensorOptions.map(address => <option key={address} value={address}>
                            {locations.has(address) ? `${locations.get(address)} · ${address}` : address}
                        </option>)}
                    </select>
                </label>
            </div>
            {sensorMacAddress ? <>
                <SensorHistory key={sensorMacAddress} sensorMacAddress={sensorMacAddress} active={active}
                    onBack={() => {
                        onSelectSensor("");
                        sensorSelect.current?.focus({ preventScroll: true });
                    }} />
            </> : <>
                {latestTelemetry.error && <p className="error-message" role="alert">Could not update latest readings. Retrying automatically.</p>}
                {!latestTelemetry.readings && !latestTelemetry.error && <p role="status">Loading latest readings…</p>}
                {latestTelemetry.readings?.length === 0 && <p>No readings yet.</p>}
                {!!latestTelemetry.readings?.length && <div className="telemetry-table-wrapper" tabIndex={0} role="region" aria-label="Latest telemetry readings">
                    <table>
                        <thead><tr><th>Sensor</th><th>Metric</th><th>Value</th><th>Last updated</th><th>History</th></tr></thead>
                        <tbody>
                            {latestTelemetry.readings.map(reading => (
                                <tr key={JSON.stringify([reading.sensorMacAddress, reading.metricName.toUpperCase()])}>
                                    <td>{locations.get(reading.sensorMacAddress) ?? reading.sensorMacAddress}
                                        {locations.has(reading.sensorMacAddress) && <small className="telemetry-sensor-address">{reading.sensorMacAddress}</small>}
                                    </td>
                                    <td>{reading.metricName}</td>
                                    <td className={readingTone(reading)}>{reading.value} {reading.unit}</td>
                                    <td className={readingTone(reading)}><time dateTime={reading.timestamp}>{readingTime.format(new Date(reading.timestamp))}</time></td>
                                    <td><button type="button" className="mosaic-link-button"
                                        aria-label={`Full history for ${reading.sensorMacAddress}`}
                                        onClick={() => onSelectSensor(reading.sensorMacAddress)}>Full history</button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>}
            </>}
        </ListPanel>
    );
}

function SensorHistory({ active, sensorMacAddress, onBack }: {
    active: boolean;
    sensorMacAddress: string;
    onBack: () => void;
}) {
    const [history, setHistory] = useState<History>();
    const [loadError, setLoadError] = useState("");
    const [filter, setFilter] = useState<Filter>(allTime);
    const [bounds, setBounds] = useState(() => resolveRange(allTime));
    const [offset, setOffset] = useState(0);
    const [draft, setDraft] = useState<Draft>();
    const [filterError, setFilterError] = useState("");

    useEffect(() => {
        if (!active) return;

        const controller = new AbortController();
        async function load() {
            try {
                const query = new URLSearchParams({
                    start: bounds.start.toISOString(), end: bounds.end.toISOString(),
                    limit: String(pageSize), offset: String(offset), sensorMacAddress,
                });
                const response = await apiFetch(`/api/telemetry/history/range?${query}`, { signal: controller.signal });
                if (!response.ok) throw new Error();
                const result = await response.json() as Pick<History, "readings" | "truncated">;
                if (!controller.signal.aborted) {
                    setHistory(previous => ({
                        ...result, offset,
                        readings: [...(previous?.readings.slice(0, offset) ?? []), ...result.readings.slice().reverse()],
                    }));
                    setLoadError("");
                }
            } catch {
                if (!controller.signal.aborted) setLoadError("Could not load telemetry history.");
            }
        }

        void load();
        return () => controller.abort();
    }, [active, bounds, offset, sensorMacAddress]);

    function closeEditor() {
        setDraft(undefined);
        setFilterError("");
    }

    function applyFilter(next: Filter) {
        closeEditor();

        setHistory(undefined);
        setLoadError("");
        setOffset(0);
        setBounds(resolveRange(next));
        setFilter(next);
    }

    function openCustomRange() {
        if (draft) return;
        const range = filter.id === "all" ? resolveRange(presets[2]) : bounds;
        setDraft({ start: localFields(range.start), end: localFields(range.end) });
    }

    function editDraft(boundary: keyof Draft, field: keyof Fields, value: string) {
        setFilterError("");
        setDraft(current => current && { ...current, [boundary]: { ...current[boundary], [field]: value } });
    }

    function searchCustomRange(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!draft) return;

        if (!draft.start.date || !draft.end.date) {
            setFilterError("Enter both a start date and an end date.");
            return;
        }

        const start = parseBoundary(draft.start, false);
        const end = parseBoundary(draft.end, true);
        if (!start || !end) setFilterError("Choose valid start and end dates and times.");
        else if (start > end) setFilterError("The end must be on or after the start.");
        else applyFilter({ id: "custom", bounds: { start, end } });
    }

    return (
        <>
            <div className="history-filter">
                <div className="history-filter-header history-range-row">
                    <div className="history-presets" role="group" aria-label="Telemetry time range">
                        <button type="button" aria-pressed={filter.id === "all" && !draft} onClick={() => applyFilter(allTime)}>All time</button>
                        {presets.map(preset => (
                            <button key={preset.id} type="button" aria-pressed={filter.id === preset.id && !draft}
                                onClick={() => applyFilter(preset)}>{preset.label}</button>
                        ))}
                        <button type="button" aria-pressed={filter.id === "custom" || !!draft} onClick={openCustomRange}>
                            Custom range
                        </button>
                    </div>
                    <button type="button" className="secondary-button history-back" onClick={onBack}
                        aria-label="Back to latest readings">
                        <ArrowLeft size={16} aria-hidden="true" /> Back
                    </button>
                </div>

                {draft && (
                    <form className="history-custom" noValidate onSubmit={searchCustomRange}>
                        <div className="telemetry-range">
                            {(["start", "end"] as const).map(boundary => (
                                <fieldset className="history-boundary" key={boundary}>
                                    <legend>{boundary === "start" ? "From" : "To"}</legend>
                                    <div className="history-boundary-fields">
                                        <label className="form-group">
                                            {boundary === "start" ? "Start date" : "End date"}
                                            <input type="date" value={draft[boundary].date} required
                                                onChange={event => editDraft(boundary, "date", event.target.value)} />
                                        </label>
                                        <label className="form-group">
                                            {boundary === "start" ? "Start time" : "End time"}
                                            <input type="time" value={draft[boundary].time}
                                                onChange={event => editDraft(boundary, "time", event.target.value)} />
                                        </label>
                                    </div>
                                </fieldset>
                            ))}
                        </div>
                        <p className="range-help">Times are local to this device. Clear the times to search whole days.</p>
                        {filterError && <p className="error-message" role="alert">{filterError}</p>}
                        <div className="history-filter-actions">
                            <button type="submit" className="primary-button">Apply range</button>
                            <button type="button" className="secondary-button" onClick={closeEditor}>Cancel</button>
                        </div>
                    </form>
                )}

                {history && (
                    <p className="history-results-summary">
                        <strong>{history.readings.length} {history.readings.length === 1 ? "reading" : "readings"} loaded</strong>
                        {filter.id !== "all" && <span>{dateTime.format(bounds.start)} – {dateTime.format(bounds.end)} (local)</span>}
                    </p>
                )}
            </div>

            {loadError && <div>
                <p className="error-message" role="alert">{loadError}</p>
                <button type="button" className="secondary-button" onClick={() => {
                    setLoadError("");
                    setBounds(previous => ({ ...previous }));
                }}>Retry</button>
            </div>}
            {!history && !loadError && <p role="status">Loading telemetry…</p>}
            {history && (history.readings.length === 0 ? <p>No readings in this time range.</p> : (
                <div className="telemetry-table-wrapper" tabIndex={0} role="region" aria-label="Telemetry history readings">
                    <table>
                        <thead>
                            <tr><th>Sensor</th><th>Metric</th><th>Value</th><th>Unit</th><th>Timestamp</th></tr>
                        </thead>
                        <tbody>
                            {history.readings.map((reading, index) => (
                                <tr key={`${reading.timestamp}-${index}`}>
                                    <td>{reading.sensorMacAddress}</td>
                                    <td>{reading.metricName}</td>
                                    <td className={readingTone(reading)}>{reading.value}</td>
                                    <td>{reading.unit}</td>
                                    <td className={readingTone(reading)}><time dateTime={reading.timestamp}>{readingTime.format(new Date(reading.timestamp))}</time></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}
            {history?.truncated && <button type="button" className="secondary-button history-load-older"
                disabled={history.offset !== offset || !!loadError}
                onClick={() => setOffset(history.readings.length)}>
                {history.offset !== offset && !loadError ? "Loading older readings…" : "Load older readings"}
            </button>}
        </>
    );
}
