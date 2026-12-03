import ListPanel from "./ListPanel";
import { apiFetch } from "../api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";


type MeshNode = {
    id: string;
    label: string;
    category: string;
    isOnline: boolean;
    isGateway: boolean;
};

type MeshConnection = {
    fromMacAddress: string;
    toMacAddress: string;
    powerCost: number;
    isAvailable: boolean;
};

type MeshTopology = {
    gatewayId: string;
    nodes: MeshNode[];
    connections: MeshConnection[];
};

type MeshReachability = {
    gatewayId: string;
    reachableNodes: string[];
    unreachableOnlineNodes: string[];
    offlineNodes: string[];
};

type MeshRoute = {
    gatewayId: string;
    destinationMacAddress: string;
    isReachable: boolean;
    hopCount: number;
    path: string[];
    message: string;
};

type MeshMst = {
    gatewayId: string;
    algorithm: string;
    includedNodes: string[];
    selectedConnections: Array<{
        fromMacAddress: string;
        toMacAddress: string;
        powerCost: number;
    }>;
    totalPowerCost: number;
    isComplete: boolean;
    unreachableOnlineNodes: string[];
    message: string;
};

async function readResponse<T>(response: Response): Promise<T> {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.message ?? `Request failed (${response.status}).`);
    }
    return data as T;
}

function shortNodeName(node: MeshNode | undefined, id: string): string {
    if (!node) return id === "GATEWAY" ? "Gateway" : id.slice(-5);
    if (node.isGateway) return "Gateway";
    return node.label || id.slice(-5);
}

const nodeMarkers = {
    gateway: { symbol: "G", label: "Gateway" },
    online: { symbol: "●", label: "Reachable" },
    unreachable: { symbol: "!", label: "Online but unreachable" },
    offline: { symbol: "×", label: "Offline" },
} as const;

function MeshStatusMarker({ status }: { status: keyof typeof nodeMarkers }) {
    return <span className={`mesh-status-marker ${status}`} aria-hidden="true">{nodeMarkers[status].symbol}</span>;
}

function TopologyMap({ topology, mst, reachability }: {
    topology: MeshTopology;
    mst: MeshMst | null;
    reachability: MeshReachability | null;
}) {
    const unreachable = new Set(reachability?.unreachableOnlineNodes);
    const container = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(640);
    const sensors = topology.nodes.filter(node => !node.isGateway);
    const columns = Math.max(1, Math.floor(width / 156));
    const rowCount = Math.ceil(sensors.length / columns);
    const height = rowCount ? 236 + (rowCount - 1) * 114 : 128;
    const labelWidth = Math.min(138, Math.max(1, width - 12));

    useEffect(() => {
        const graph = container.current;
        if (!graph) return;

        const observer = new ResizeObserver(([entry]) => {
            const measured = Math.floor(entry.contentRect.width);
            if (measured > 0) setWidth(measured);
        });
        observer.observe(graph);
        return () => observer.disconnect();
    }, []);

    const positions = new Map<string, { x: number; y: number }>([
        [topology.gatewayId, { x: width / 2, y: 40 }],
    ]);
    sensors.forEach((node, index) => {
        const row = Math.floor(index / columns);
        const nodesInRow = Math.min(columns, sensors.length - row * columns);
        positions.set(node.id, {
            x: (width / nodesInRow) * (index % columns + 0.5),
            y: 147 + row * 114,
        });
    });

    const edgeKey = (from: string, to: string) => [from, to].sort().join("|");
    const mstEdges = new Set((mst?.selectedConnections ?? []).map(edge => edgeKey(edge.fromMacAddress, edge.toMacAddress)));
    const showLinkCosts = topology.connections.length <= 12;

    return (
        <div ref={container} className="mesh-graph-wrap" role="region" tabIndex={0} aria-label="Scrollable topology map">
            <svg className="mesh-graph" viewBox={`0 0 ${width} ${height}`} width={width} height={height}
                role="img" aria-label="Mesh network graph showing the gateway, registered sensors and wireless connections">
                {topology.connections.map(connection => {
                    const start = positions.get(connection.fromMacAddress);
                    const end = positions.get(connection.toMacAddress);
                    if (!start || !end) return null;
                    const key = edgeKey(connection.fromMacAddress, connection.toMacAddress);
                    const selected = mstEdges.has(key);
                    const cost = connection.powerCost.toFixed(2);
                    return (
                        <g key={key}>
                            <title>{connection.fromMacAddress} to {connection.toMacAddress} · Power cost {cost}</title>
                            <line x1={start.x} y1={start.y} x2={end.x} y2={end.y}
                                className={`mesh-edge ${connection.isAvailable ? "available" : "unavailable"} ${selected ? "mst" : ""}`} />
                            {showLinkCosts && (
                                <text x={(start.x + end.x) / 2} y={(start.y + end.y) / 2 - 9}
                                    className="mesh-edge-label">{cost}</text>
                            )}
                        </g>
                    );
                })}
                {topology.nodes.map(node => {
                    const point = positions.get(node.id);
                    if (!point) return null;
                    const label = shortNodeName(node, node.id);
                    const kind = node.isGateway ? "gateway" : !node.isOnline ? "offline"
                        : unreachable.has(node.id) ? "unreachable" : "online";
                    const status = node.isGateway ? "Central gateway" : nodeMarkers[kind].label;
                    return (
                        <g key={node.id}>
                            <title>{label} · {node.id} · {status}</title>
                            <circle cx={point.x} cy={point.y} r={node.isGateway ? 27 : 23}
                                className={`mesh-node ${kind}`} />
                            <text x={point.x} y={point.y + 4} className="mesh-node-icon">
                                {nodeMarkers[kind].symbol}
                            </text>
                            <foreignObject x={point.x - labelWidth / 2} y={point.y + 30} width={labelWidth} height={52}>
                                <div className="mesh-node-caption">
                                    <div className="mesh-node-label">{label}</div>
                                    <div className="mesh-node-subtitle">{status}</div>
                                </div>
                            </foreignObject>
                        </g>
                    );
                })}
            </svg>
        </div>
    );
}

function MeshNetworkDashboard({ active }: { active: boolean }) {
    const [topology, setTopology] = useState<MeshTopology | null>(null);
    const [reachability, setReachability] = useState<MeshReachability | null>(null);
    const [mst, setMst] = useState<MeshMst | null>(null);
    const [route, setRoute] = useState<MeshRoute | null>(null);
    const [selectedDestination, setSelectedDestination] = useState("");
    const [fromNode, setFromNode] = useState("GATEWAY");
    const [toNode, setToNode] = useState("");
    const [powerCost, setPowerCost] = useState("1.0");
    const [loading, setLoading] = useState(true);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState("");
    const [connectionError, setConnectionError] = useState("");
    const [message, setMessage] = useState("");

    const requestedRoute = useRef("");
    const networkRequest = useRef({ version: 0 });
    const loadNetwork = useCallback(async () => {
        const request = ++networkRequest.current.version;
        const destination = requestedRoute.current;
        try {
            const query = destination ? "?" + new URLSearchParams({ destination }) : "";
            const response = await apiFetch("/api/network/snapshot" + query);
            const snapshot = await readResponse<{
                topology: MeshTopology; reachability: MeshReachability; mst: MeshMst; route: MeshRoute | null;
            }>(response);
            if (request !== networkRequest.current.version) return;
            const { topology: topologyData, reachability: reachabilityData, mst: mstData } = snapshot;
            if (requestedRoute.current === destination) setRoute(snapshot.route);
            setTopology(topologyData);
            setReachability(reachabilityData);
            setMst(mstData);
            setSelectedDestination((current) => {
                if (current && topologyData.nodes.some((node) => node.id === current && !node.isGateway)) return current;
                return topologyData.nodes.find((node) => !node.isGateway && node.isOnline)?.id ?? "";
            });
            setToNode((current) => current && topologyData.nodes.some((node) => node.id === current) ? current : topologyData.nodes.find((node) => !node.isGateway)?.id ?? "");
            setError("");
        } catch (err) {
            if (request === networkRequest.current.version) {
                setRoute(null);
                setError(err instanceof Error ? err.message : "Unable to load the mesh network.");
            }
        } finally {
            if (request === networkRequest.current.version) setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!active) return;
        const requestTracker = networkRequest.current;
        let stopped = false;
        let timer: number;
        async function refresh() {
            await loadNetwork();
            if (!stopped) timer = window.setTimeout(() => void refresh(), 3000);
        }
        timer = window.setTimeout(() => void refresh(), 0);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            requestTracker.version++;
        };
    }, [active, loadNetwork]);

    const nodeById = useMemo(() => new Map((topology?.nodes ?? []).map((node) => [node.id, node])), [topology]);

    async function findRoute() {
        if (!selectedDestination) return;
        requestedRoute.current = selectedDestination;
        setRoute(null);
        await loadNetwork();
    }

    async function addConnection(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setConnectionError("");
        setMessage("");

        if (!fromNode || !toNode || fromNode === toNode) {
            setConnectionError("Select two different nodes.");
            return;
        }

        const cost = Number(powerCost);
        const costInput = event.currentTarget.querySelector<HTMLInputElement>("#mesh-cost");
        if (!powerCost.trim() || !Number.isFinite(cost) || cost < 0.01 || costInput?.validity.stepMismatch) {
            setConnectionError("Enter a power cost of at least 0.01 using up to two decimal places.");
            costInput?.focus();
            return;
        }

        setWorking(true);
        try {
            const response = await apiFetch(`/api/network/connections`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fromMacAddress: fromNode, toMacAddress: toNode, powerCost: cost }),
            });
            await readResponse<unknown>(response);
            setMessage("Mesh connection added successfully.");
            await loadNetwork();
        } catch (err) {
            setConnectionError(err instanceof Error ? err.message : "Unable to add the connection.");
        } finally {
            setWorking(false);
        }
    }

    async function removeConnection(connection: MeshConnection) {
        setWorking(true);
        setError("");
        setMessage("");
        try {
            const query = new URLSearchParams({
                fromMacAddress: connection.fromMacAddress,
                toMacAddress: connection.toMacAddress,
            });
            const response = await apiFetch(`/api/network/connections?${query}`, { method: "DELETE" });
            const result = await readResponse<{ message: string }>(response);
            setMessage(result.message);
            await loadNetwork();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unable to remove the connection.");
        } finally {
            setWorking(false);
        }
    }

    return (
        <div className="mesh-dashboard">
            {error && <div className="mesh-notice mesh-error" role="alert">{error}</div>}
            {error && !topology && (
                <button type="button" className="mesh-secondary-button" onClick={() => void loadNetwork()}>
                    Retry loading network
                </button>
            )}
            {message && <div className="mesh-notice mesh-success" role="status">{message}</div>}

            {loading && !topology ? <section className="mesh-panel"><p>Loading network topology...</p></section> : topology ? <>
                <section className="mesh-panel">
                    <div className="mesh-section-heading mesh-map-heading">
                        <div>
                            <h3>Network topology map</h3>
                            <p>Green links are available. Dashed grey links are unavailable. Blue-highlighted links belong to the current MST.</p>
                        </div>
                        <span className="mesh-live-pill">● Live snapshot</span>
                    </div>
                    <TopologyMap topology={topology} mst={mst} reachability={reachability} />
                    <div className="mesh-legend">
                        {(Object.keys(nodeMarkers) as Array<keyof typeof nodeMarkers>).map(kind => (
                            <span key={kind}><MeshStatusMarker status={kind} />{nodeMarkers[kind].label}</span>
                        ))}
                        <span><i className="legend-line mst-line" /> MST connection</span>
                    </div>
                </section>

                <div className="mesh-two-column">
                    <section className="mesh-panel">
                        <div className="mesh-section-heading"><div><h3>Find a network route</h3><p>Find the minimum-hop path using Breadth-First Search.</p></div></div>
                        <div className="mesh-form-row"><label htmlFor="mesh-route-target">Destination sensor</label><select id="mesh-route-target" value={selectedDestination} onChange={(event) => { setSelectedDestination(event.target.value); requestedRoute.current = ""; setRoute(null); }}><option value="">Choose a sensor</option>{topology.nodes.filter((node) => !node.isGateway).map((node) => <option key={node.id} value={node.id}>{node.label} — {node.isOnline ? "Online" : "Offline"}</option>)}</select><button type="button" className="mesh-primary-button" disabled={working || !selectedDestination} onClick={() => void findRoute()}>Find route</button></div>
                        {!working && route && <div className={`mesh-result ${route.isReachable ? "good" : "bad"}`}><strong>{route.isReachable ? `Route found · ${route.hopCount} ${route.hopCount === 1 ? "hop" : "hops"}` : "No active route"}</strong><p>{route.message}</p>{route.path.length > 0 && <div className="mesh-route-path">{route.path.map((id, index) => <span key={id}>{index > 0 && <b>→</b>}{shortNodeName(nodeById.get(id), id)}</span>)}</div>}</div>}
                    </section>
                    <ListPanel className="mesh-panel" title="Reachability" description="See which sensors the gateway can reach."
                        summary={reachability?.reachableNodes.length}>
                        <div className="mesh-reach-list scroll-list" tabIndex={0} role="region" aria-label="Sensor reachability lists">
                            <div><MeshStatusMarker status="online" /><div><strong>Reachable nodes</strong><p>{reachability?.reachableNodes.length ? reachability.reachableNodes.join(", ") : "None"}</p></div></div>
                            <div><MeshStatusMarker status="unreachable" /><div><strong>Online but unreachable</strong><p>{reachability?.unreachableOnlineNodes.length ? reachability.unreachableOnlineNodes.join(", ") : "None"}</p></div></div>
                            <div><MeshStatusMarker status="offline" /><div><strong>Offline nodes</strong><p>{reachability?.offlineNodes.length ? reachability.offlineNodes.join(", ") : "None"}</p></div></div>
                        </div>
                    </ListPanel>
                </div>

                <section className="mesh-panel mesh-mst-panel" aria-labelledby="mesh-mst-title">
                    <header className="mesh-section-heading">
                        <div>
                            <h3 id="mesh-mst-title">Minimum Spanning Tree</h3>
                            <p>Lowest-cost links connecting sensors reachable from the gateway.</p>
                        </div>
                    </header>
                    {mst ? (
                        <>
                            <div className="mesh-mst-summary">
                                <div><span>Total power cost</span><strong>{mst.totalPowerCost.toFixed(2)}</strong></div>
                                <div><span>Selected links</span><strong>{mst.selectedConnections.length}</strong></div>
                                <div><span>Coverage</span><strong>{mst.isComplete ? "Complete" : "Partial"}</strong></div>
                            </div>
                            <p className="mesh-muted-note">{mst.message}</p>
                            {!!mst.selectedConnections.length && (
                                <ListPanel className="mesh-connection-list" title="Spanning tree links" heading="h4"
                                    summary={mst.selectedConnections.length}>
                                    <div className="mesh-table-wrap" tabIndex={0} role="region" aria-label="Spanning tree links table">
                                        <table className="mesh-table">
                                            <thead><tr><th>From node</th><th>To node</th><th>Power cost</th></tr></thead>
                                            <tbody>
                                                {mst.selectedConnections.map(edge => (
                                                    <tr key={`${edge.fromMacAddress}-${edge.toMacAddress}`}>
                                                        <td>{shortNodeName(nodeById.get(edge.fromMacAddress), edge.fromMacAddress)}</td>
                                                        <td>{shortNodeName(nodeById.get(edge.toMacAddress), edge.toMacAddress)}</td>
                                                        <td>{edge.powerCost.toFixed(2)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </ListPanel>
                            )}
                        </>
                    ) : <p className="mesh-muted-note">Spanning tree information is unavailable.</p>}
                </section>

                <section className="mesh-panel">
                    <div className="mesh-section-heading"><div><h3>Manage mesh connections</h3><p>Add or remove a simulated wireless link. The topology and MST refresh after each change.</p></div></div>
                    <form className="mesh-connection-form" noValidate onSubmit={(event) => void addConnection(event)}>
                        <div><label htmlFor="mesh-from">From node</label><select id="mesh-from" value={fromNode} onChange={(event) => setFromNode(event.target.value)}>{topology.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}</select></div>
                        <div><label htmlFor="mesh-to">To node</label><select id="mesh-to" value={toNode} onChange={(event) => setToNode(event.target.value)}>{topology.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}</select></div>
                        <div><label htmlFor="mesh-cost">Power cost</label><input id="mesh-cost" type="number" min="0.01" step="0.01" value={powerCost} onChange={(event) => setPowerCost(event.target.value)} required /></div>
                        <button type="submit" className="mesh-primary-button" disabled={working}>Add connection</button>
                    </form>
                    {connectionError && <p className="error-message" role="alert">{connectionError}</p>}
                    <ListPanel className="mesh-connection-list" title="Existing links" heading="h4" summary={topology.connections.length}>
                    <div className="mesh-table-wrap" tabIndex={0} role="region" aria-label="Existing mesh links table"><table className="mesh-table"><thead><tr><th>Connection</th><th>Cost</th><th>Availability</th><th>Action</th></tr></thead><tbody>
                        {topology.connections.map((connection) => <tr key={`${connection.fromMacAddress}-${connection.toMacAddress}`}><td>{shortNodeName(nodeById.get(connection.fromMacAddress), connection.fromMacAddress)} → {shortNodeName(nodeById.get(connection.toMacAddress), connection.toMacAddress)}</td><td>{connection.powerCost.toFixed(2)}</td><td><span className={`mesh-status ${connection.isAvailable ? "online" : "offline"}`}>{connection.isAvailable ? "Available" : "Unavailable"}</span></td><td><button type="button" className="mesh-remove-button" disabled={working} onClick={() => void removeConnection(connection)}>Remove</button></td></tr>)}
                    </tbody></table></div>
                    </ListPanel>
                </section>

                <ListPanel className="mesh-panel" title="Node inventory" description="Current registered gateway and sensor devices." summary={topology.nodes.length}>
                    <div className="mesh-table-wrap" tabIndex={0} role="region" aria-label="Registered nodes table"><table className="mesh-table"><thead><tr><th>Node</th><th>Category</th><th>Status</th></tr></thead><tbody>
                        {topology.nodes.map((node) => <tr key={node.id}><td><strong>{node.label}</strong><small>{node.id}</small></td><td>{node.category}</td><td><span className={`mesh-status ${node.isOnline ? "online" : "offline"}`}>{node.isOnline ? "Online" : "Offline"}</span></td></tr>)}
                    </tbody></table></div>
                </ListPanel>
            </> : <section className="mesh-panel"><p>Network topology is not available.</p></section>}
        </div>
    );
}

export default MeshNetworkDashboard;
