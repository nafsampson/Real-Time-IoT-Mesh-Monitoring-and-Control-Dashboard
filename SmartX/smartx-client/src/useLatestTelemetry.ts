import { useEffect, useState } from "react";
import { apiFetch } from "./api";

export interface Reading {
    sensorMacAddress: string;
    metricName: string;
    timestamp: string;
    value: string;
    unit: string;
    isOutOfRange?: boolean;
}

export function readingTone(reading: Reading) {
    if (reading.isOutOfRange === undefined) return undefined;
    return reading.isOutOfRange ? "reading-out-of-range" : "reading-normal";
}

export const readingTime = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "medium",
});

export function useLatestTelemetry(active: boolean) {
    const [readings, setReadings] = useState<Reading[]>();
    const [error, setError] = useState(false);

    useEffect(() => {
        if (!active) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;

        async function load() {
            try {
                const response = await apiFetch("/api/telemetry/history/latest", { signal: controller.signal });
                if (!response.ok) throw new Error();
                const result: Reading[] = await response.json();
                if (controller.signal.aborted) return;
                result.sort((a, b) => a.sensorMacAddress.localeCompare(b.sensorMacAddress)
                    || a.metricName.localeCompare(b.metricName));
                setReadings(result);
                setError(false);
            } catch {
                if (!controller.signal.aborted) setError(true);
            } finally {
                if (!controller.signal.aborted) timer = setTimeout(load, 3000);
            }
        }

        void load();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [active]);

    return { readings, error };
}
