import { useState, type ReactNode } from "react";
import {
    Activity, LayoutDashboard, LogOut, Moon, Network, PanelLeftClose,
    PanelLeftOpen, Sun, Terminal,
} from "lucide-react";

const modules = [
    { id: "overview", title: "Gateway Overview", short: "Overview", icon: LayoutDashboard },
    { id: "ingestion", title: "Sensor Data Ingestion", short: "Ingestion", icon: Activity },
    { id: "commands", title: "Command Stream & History", short: "Commands", icon: Terminal },
    { id: "network", title: "Network Topology", short: "Network", icon: Network },
] as const;

export type Module = typeof modules[number]["id"];
export type Theme = "light" | "dark";

export function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
    const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    const Icon = theme === "dark" ? Sun : Moon;
    return (
        <button className="mosaic-icon-button" type="button" aria-label={label} title={label} onClick={onToggle}>
            <Icon size={17} aria-hidden="true" />
        </button>
    );
}

interface ShellProps {
    activeModule: Module;
    onNavigate: (module: Module) => void;
    theme: Theme;
    onToggleTheme: () => void;
    onSignOut: () => void;
    children: ReactNode;
}

export default function DashboardShell({
    activeModule, onNavigate, theme, onToggleTheme, onSignOut, children,
}: ShellProps) {
    const [compact, setCompact] = useState(false);
    const module = modules.find(item => item.id === activeModule) ?? modules[0];
    const SidebarIcon = compact ? PanelLeftOpen : PanelLeftClose;
    const sidebarLabel = compact ? "Expand sidebar" : "Collapse sidebar";

    return (
        <div className="mosaic-shell" data-sidebar={compact ? "compact" : "expanded"}>
            <aside className="mosaic-sidebar" id="smartx-sidebar">
                <div className="mosaic-brand">
                    <span className="mosaic-brand-mark"><Network size={20} aria-hidden="true" /></span>
                    <div className="mosaic-brand-copy"><strong>Smart X</strong><span>IoT mesh gateway</span></div>
                </div>

                <nav className="mosaic-nav" aria-label="Smart X modules">
                    {modules.map(item => (
                        <button type="button" key={item.id} aria-pressed={activeModule === item.id}
                            aria-label={item.title} title={item.title} onClick={() => onNavigate(item.id)}>
                            <item.icon size={18} aria-hidden="true" />
                            <span>{item.short}</span>
                        </button>
                    ))}
                </nav>
            </aside>

            <div className="mosaic-workspace">
                <header className="mosaic-topbar">
                    <div className="mosaic-breadcrumb">
                        <button className="mosaic-icon-button mosaic-sidebar-toggle" type="button"
                            aria-expanded={!compact} aria-controls="smartx-sidebar" aria-label={sidebarLabel}
                            title={sidebarLabel} onClick={() => setCompact(value => !value)}>
                            <SidebarIcon size={17} aria-hidden="true" />
                        </button>
                        <strong>{module.short}</strong>
                    </div>
                    <div className="mosaic-tools">
                        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
                        <button type="button" className="mosaic-sign-out" onClick={onSignOut}>
                            <LogOut size={16} aria-hidden="true" /> Sign out
                        </button>
                    </div>
                </header>

                <main className="dashboard mosaic-content">
                    <h1 className="mosaic-page-title">{module.title}</h1>
                    {children}
                </main>
            </div>
        </div>
    );
}
