import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";

export interface DashboardAlert {
    id: string;
    sensorMacAddress: string;
    type: string;
    severity: string;
    message: string;
    createdAt: string;
    resolvedAt: string | null;
}

export function useSystemAlerts() {
    const [alerts, setAlerts] = useState<DashboardAlert[]>();
    const [notifications, setNotifications] = useState<DashboardAlert[]>([]);
    const [loadError, setLoadError] = useState(false);
    const seenAlerts = useRef(new Set<string>());

    useEffect(() => {
        const controller = new AbortController();
        const seen = seenAlerts.current;
        let initialized = false;
        let timer: ReturnType<typeof setTimeout>;

        async function poll() {
            try {
                const response = await apiFetch("/api/dashboard/alerts", { signal: controller.signal });
                if (!response.ok) throw new Error();
                const snapshot: DashboardAlert[] = await response.json();
                if (controller.signal.aborted) return;

                const incoming = initialized ? snapshot.filter(alert => !seen.has(alert.id)) : [];
                for (const alert of snapshot) {
                    seen.delete(alert.id);
                    seen.add(alert.id);
                }
                if (seen.size > 256) {
                    const expired = [...seen].slice(0, seen.size - 256);
                    for (const id of expired) seen.delete(id);
                }
                initialized = true;
                if (incoming.length) {
                    incoming.reverse();
                    setNotifications(current => [...current, ...incoming].slice(-20));
                }
                setAlerts(snapshot);
                setLoadError(false);
            } catch {
                if (!controller.signal.aborted) setLoadError(true);
            } finally {
                if (!controller.signal.aborted) timer = setTimeout(poll, 3000);
            }
        }

        void poll();
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, []);

    const notifySimulation = useCallback((alert: DashboardAlert, created: boolean, timestamp: string) => {
        if (created && seenAlerts.current.has(alert.id)) return;
        seenAlerts.current.add(alert.id);
        const notification = created ? alert : {
            ...alert,
            id: `${alert.id}:simulation:${timestamp}`,
            message: "Test reading crossed the threshold. An alert for this issue is already open.",
        };
        setNotifications(current => [notification, ...current].slice(0, 20));
    }, []);

    const dismiss = useCallback((id: string) => {
        setNotifications(current => current.filter(alert => alert.id !== id));
    }, []);

    return { alerts, notifications, loadError, dismiss, notifySimulation };
}
