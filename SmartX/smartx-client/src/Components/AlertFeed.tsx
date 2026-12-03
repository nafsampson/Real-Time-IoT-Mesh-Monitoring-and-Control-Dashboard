import { useEffect, useState, type ReactNode } from "react";
import { Bell, CircleAlert, CircleCheck, TriangleAlert, X } from "lucide-react";
import type { DashboardAlert } from "../useSystemAlerts";

const alertTime = new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});

function appearance(alert: DashboardAlert) {
    const severity = alert.severity.toLowerCase();
    const restored = alert.type === "Connection" && severity === "normal";
    const status = alert.resolvedAt ? "Resolved" : restored ? "Restored" : alert.severity;
    const tone = alert.resolvedAt ? "muted" : restored ? "success"
        : severity === "critical" ? "danger" : severity === "high" || severity === "medium" ? "warning" : "muted";
    const Icon = alert.resolvedAt || restored ? CircleCheck
        : tone === "danger" ? CircleAlert : tone === "warning" ? TriangleAlert : Bell;
    return { severity, status, tone, Icon };
}

function AlertFeed({ alerts, locations, loadError, priorityAlertsLink }: {
    alerts: DashboardAlert[] | undefined;
    locations: Map<string, string>;
    loadError: boolean;
    priorityAlertsLink: ReactNode;
}) {
    const openIssues = alerts?.filter(alert => !alert.resolvedAt && alert.severity.toLowerCase() !== "normal").length ?? 0;

    return (
        <section id="system-alerts" className="mosaic-card system-alerts" tabIndex={-1} aria-labelledby="system-alerts-title">
            <header className="mosaic-card-header">
                <h2 id="system-alerts-title"><Bell size={17} aria-hidden="true" /> System Alerts
                    {alerts && <span className="list-panel-count" aria-label={`${alerts.length} recent alerts`}>{alerts.length}</span>}
                </h2>
                <div className="system-alerts-actions">
                    {openIssues > 0 && <span className="notification-status tone-warning">{openIssues} open in recent alerts</span>}
                    {priorityAlertsLink}
                </div>
            </header>
            <div className="mosaic-card-body">
            {loadError && <p className="error-message" role="alert">Unable to update system alerts. Retrying automatically.</p>}
            {!alerts?.length ? (
                <div className="notification-empty"><Bell size={17} aria-hidden="true" />
                    {alerts ? "No recent alerts" : loadError ? "Alerts unavailable" : "Loading alerts…"}
                </div>
            ) : (
                <ul className="notification-list scroll-list" role="list" tabIndex={0} aria-label="Recent system alerts">
                    {alerts.map(alert => {
                        const { severity, status, tone, Icon } = appearance(alert);
                        const location = locations.get(alert.sensorMacAddress.toLowerCase());
                        return (
                            <li className="notification-row" key={alert.id}>
                                <span className={`notification-icon tone-${tone}`}><Icon size={17} aria-hidden="true" /></span>
                                <div className="notification-copy">
                                    <strong>{alert.type}</strong>
                                    <p>{alert.message}</p>
                                    <div className="notification-origin">
                                        {location && <span>{location}</span>}
                                        <small className="notification-address">{alert.sensorMacAddress}</small>
                                    </div>
                                </div>
                                <div className="notification-meta">
                                    <span className={`notification-status tone-${tone}`}>{status}</span>
                                    <time dateTime={alert.createdAt}>Raised {alertTime.format(new Date(alert.createdAt))}</time>
                                    {alert.resolvedAt && (
                                        <time dateTime={alert.resolvedAt}>Resolved {alertTime.format(new Date(alert.resolvedAt))}</time>
                                    )}
                                    {alert.resolvedAt && severity !== "normal" && <span>Original severity {alert.severity}</span>}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
            </div>
        </section>
    );
}

function AlertToast({ alert, location, dismiss, view }: {
    alert: DashboardAlert;
    location?: string;
    dismiss: (id: string) => void;
    view: () => void;
}) {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const { status, tone, Icon } = appearance(alert);

    useEffect(() => {
        if (hovered || focused) return;
        const timer = window.setTimeout(() => dismiss(alert.id), 8000);
        return () => window.clearTimeout(timer);
    }, [alert.id, dismiss, focused, hovered]);

    return (
        <article className={`alert-toast tone-${tone}`} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)} onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
            }}>
            <span className={`notification-icon tone-${tone}`}><Icon size={17} aria-hidden="true" /></span>
            <div className="alert-toast-content">
                <strong>{alert.type}</strong> <span className={`notification-status tone-${tone}`}>{status}</span>
                <p>{alert.message}</p>
                <small>{location ?? alert.sensorMacAddress}</small>
                <button type="button" className="mosaic-link-button" onClick={() => { dismiss(alert.id); view(); }}>
                    View system alerts
                </button>
            </div>
            <button type="button" className="mosaic-icon-button alert-toast-dismiss" aria-label={`Dismiss ${alert.type} notification`}
                onClick={() => dismiss(alert.id)}><X size={16} aria-hidden="true" /></button>
        </article>
    );
}

export function AlertToasts({ notifications, locations, dismiss, view }: {
    notifications: DashboardAlert[];
    locations: Map<string, string>;
    dismiss: (id: string) => void;
    view: () => void;
}) {
    return (
        <div className="alert-toast-stack" role="region" aria-label="Alert notifications" aria-live="polite">
            {notifications.slice(0, 3).map(alert => (
                <AlertToast key={alert.id} alert={alert} location={locations.get(alert.sensorMacAddress.toLowerCase())}
                    dismiss={dismiss} view={view} />
            ))}
        </div>
    );
}

export default AlertFeed;
