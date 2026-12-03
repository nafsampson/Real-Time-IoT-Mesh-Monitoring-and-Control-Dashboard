//--------------------------------------Start of file--------------------------------------//
// Summary: Manages the mesh graph and computes routes, reachability, and minimum spanning trees.

using SmartX.Api.Models;
using SmartX.Api.Stores;

namespace SmartX.Api.Services;
/// <summary>
/// In-memory graph representing wireless IoT links. Sensors are vertices,
/// wireless links are weighted edges, and GATEWAY is the central server vertex.
/// </summary>
public sealed class MeshNetworkService
{
    public const string GatewayId = "GATEWAY";

    private sealed record Edge(string From, string To, double PowerCost);

    private readonly object _sync = new();
    private readonly Dictionary<string, List<Edge>> _adjacency =
        new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, Edge> _edges =
        new(StringComparer.OrdinalIgnoreCase);

    public MeshNetworkService()
    {
        _adjacency[GatewayId] = new List<Edge>();

        AddSeedEdge(GatewayId, "AA:BB:CC:DD:EE:01", 2.0);
        AddSeedEdge("AA:BB:CC:DD:EE:02", "AA:BB:CC:DD:EE:04", 1.0);
        AddSeedEdge("AA:BB:CC:DD:EE:01", "AA:BB:CC:DD:EE:02", 1.2);
        AddSeedEdge("AA:BB:CC:DD:EE:02", "AA:BB:CC:DD:EE:03", 1.0);
        AddSeedEdge("AA:BB:CC:DD:EE:01", "AA:BB:CC:DD:EE:03", 2.5);
        AddSeedEdge("AA:BB:CC:DD:EE:01", "AA:BB:CC:DD:EE:05", 1.1);
        AddSeedEdge("AA:BB:CC:DD:EE:05", "AA:BB:CC:DD:EE:06", 0.9);
        AddSeedEdge("AA:BB:CC:DD:EE:02", "AA:BB:CC:DD:EE:07", 1.4);
        AddSeedEdge("AA:BB:CC:DD:EE:07", "AA:BB:CC:DD:EE:09", 1.5);
        AddSeedEdge("AA:BB:CC:DD:EE:09", "AA:BB:CC:DD:EE:10", 1.2);
    }

    private void AddSeedEdge(string from, string to, double cost)
    {
        var edge = new Edge(from, to, cost);
        _edges[CreateEdgeKey(from, to)] = edge;
        AddToAdjacency(from, edge);
        AddToAdjacency(to, edge);
    }

    private void AddToAdjacency(string node, Edge edge)
    {
        if (!_adjacency.TryGetValue(node, out var list))
        {
            list = new List<Edge>();
            _adjacency[node] = list;
        }

        if (!list.Any(existing => CreateEdgeKey(existing.From, existing.To) ==
                                  CreateEdgeKey(edge.From, edge.To)))
            list.Add(edge);
    }

    // Use one key for both link directions.

    private static string CreateEdgeKey(string first, string second) =>
        string.Compare(first, second, StringComparison.OrdinalIgnoreCase) <= 0
            ? $"{first.Trim()}|{second.Trim()}"
            : $"{second.Trim()}|{first.Trim()}";

    private static bool IsGateway(string id) =>
        string.Equals(id, GatewayId, StringComparison.OrdinalIgnoreCase);

    private static bool IsKnownNode(string id) =>
        IsGateway(id) || SensorStore.TryGetSensor(id, out _);

    internal void UpdateSensorStatus(string macAddress, bool isOnline)
    {
        lock (_sync)
            SensorStore.UpdateSensorStatus(macAddress, isOnline);
    }

    public object GetSnapshot(string? destination)
    {
        lock (_sync)
        {
            return new
            {
                topology = GetTopology(),
                reachability = GetReachability(),
                mst = GetMinimumSpanningTree(),
                route = string.IsNullOrWhiteSpace(destination) ? null : FindRoute(destination)
            };
        }
    }

    public MeshTopologyDto GetTopology()
    {
        lock (_sync)
        {
            var nodes = new List<MeshNodeDto>
            {
                new(GatewayId, "Central Smart-X Gateway", "Gateway", true, true)
            };

            nodes.AddRange(SensorStore.GetSensors().Select(sensor =>
                new MeshNodeDto(
                    sensor.MacAddress,
                    sensor.DeploymentLocation,
                    sensor.Category,
                    sensor.IsOnline,
                    false)));

            var connections = _edges.Values
                .OrderBy(edge => edge.From, StringComparer.OrdinalIgnoreCase)
                .ThenBy(edge => edge.To, StringComparer.OrdinalIgnoreCase)
                .Select(edge => new MeshEdgeDto(
                    edge.From,
                    edge.To,
                    edge.PowerCost,
                    IsNodeAvailable(edge.From) && IsNodeAvailable(edge.To)))
                .ToList();

            return new MeshTopologyDto(GatewayId, nodes, connections);
        }
    }

    public bool TryAddConnection(
        string from, string to, double powerCost, out string error)
    {
        error = string.Empty;
        if (string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(to))
        {
            error = "Both connection endpoints are required.";
            return false;
        }

        from = from.Trim();
        to = to.Trim();
        if (string.Equals(from, to, StringComparison.OrdinalIgnoreCase))
        {
            error = "A node cannot connect to itself.";
            return false;
        }

        if (!double.IsFinite(powerCost) || powerCost <= 0)
        {
            error = "Power cost must be a finite number greater than zero.";
            return false;
        }

        if (!IsKnownNode(from) || !IsKnownNode(to))
        {
            error = "Both endpoints must be the gateway or registered sensors.";
            return false;
        }

        lock (_sync)
        {
            var key = CreateEdgeKey(from, to);
            if (_edges.ContainsKey(key))
            {
                error = "A connection already exists between these nodes.";
                return false;
            }

            var edge = new Edge(from, to, powerCost);
            _edges[key] = edge;
            AddToAdjacency(from, edge);
            AddToAdjacency(to, edge);
            return true;
        }
    }

    public bool TryRemoveConnection(string from, string to)
    {
        if (string.IsNullOrWhiteSpace(from) || string.IsNullOrWhiteSpace(to))
            return false;

        lock (_sync)
        {
            var key = CreateEdgeKey(from.Trim(), to.Trim());
            if (!_edges.Remove(key, out var edge))
                return false;

            if (_adjacency.TryGetValue(edge.From, out var fromEdges))
                fromEdges.RemoveAll(item => CreateEdgeKey(item.From, item.To) == key);
            if (_adjacency.TryGetValue(edge.To, out var toEdges))
                toEdges.RemoveAll(item => CreateEdgeKey(item.From, item.To) == key);
            return true;
        }
    }

    /// <summary>Runs BFS from the gateway, following only links to online sensors.</summary>
    public MeshReachabilityDto GetReachability()
    {
        lock (_sync)
        {
            var reachable = BreadthFirstSearch(GatewayId);
            var reachableSet = new HashSet<string>(reachable, StringComparer.OrdinalIgnoreCase);
            var sensors = SensorStore.GetSensors();

            return new MeshReachabilityDto(
                GatewayId,
                reachable.Where(id => !IsGateway(id)).ToList(),
                sensors.Where(sensor => sensor.IsOnline && !reachableSet.Contains(sensor.MacAddress))
                    .Select(sensor => sensor.MacAddress).ToList(),
                sensors.Where(sensor => !sensor.IsOnline)
                    .Select(sensor => sensor.MacAddress).ToList());
        }
    }

    /// <summary>Finds the minimum-hop route from the gateway to a sensor using BFS.</summary>
    public MeshRouteDto FindRoute(string destinationMacAddress)
    {
        if (string.IsNullOrWhiteSpace(destinationMacAddress) ||
            !SensorStore.TryGetSensor(destinationMacAddress.Trim(), out var destination) ||
            destination is null)
        {
            return new MeshRouteDto(GatewayId, destinationMacAddress, false, 0,
                Array.Empty<string>(), "Sensor is not registered.");
        }

        if (!destination.IsOnline)
        {
            return new MeshRouteDto(GatewayId, destination.MacAddress, false, 0,
                Array.Empty<string>(), "Destination sensor is offline; no active route is available.");
        }

        lock (_sync)
        {
            var parent = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase)
            { [GatewayId] = null };
            var queue = new Queue<string>();
            queue.Enqueue(GatewayId);

            while (queue.Count > 0)
            {
                var current = queue.Dequeue();
                if (string.Equals(current, destination.MacAddress, StringComparison.OrdinalIgnoreCase))
                    break;

                if (!_adjacency.TryGetValue(current, out var edges))
                    continue;

                foreach (var edge in edges)
                {
                    var next = string.Equals(edge.From, current, StringComparison.OrdinalIgnoreCase)
                        ? edge.To : edge.From;

                    // Skip visited or unavailable nodes.

                    if (parent.ContainsKey(next) || !IsNodeAvailable(next))
                        continue;

                    parent[next] = current;
                    queue.Enqueue(next);
                }
            }

            if (!parent.ContainsKey(destination.MacAddress))
            {
                return new MeshRouteDto(GatewayId, destination.MacAddress, false, 0,
                    Array.Empty<string>(), "No active route from the gateway to this sensor was found.");
            }

            var path = new List<string>();
            string? step = destination.MacAddress;
            while (step is not null)
            {
                path.Add(step);
                step = parent[step];
            }
            path.Reverse();

            return new MeshRouteDto(GatewayId, destination.MacAddress, true, path.Count - 1,
                path, "Shortest-hop route found using Breadth-First Search.");
        }
    }

    /// <summary>
    /// Builds a Minimum Spanning Tree for the gateway's currently reachable
    /// component using Prim's algorithm. Only online nodes and available links
    /// are considered. PowerCost is treated as the relative energy cost of a link.
    /// </summary>
    public MeshMinimumSpanningTreeDto GetMinimumSpanningTree()
    {
        lock (_sync)
        {
            var includedNodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                GatewayId
            };
            var selectedEdges = new List<MeshMstEdgeDto>();
            var candidates = new PriorityQueue<
                (Edge Edge, string From, string To),
                (double Cost, string From, string To)>();
            double totalPowerCost = 0;

            EnqueueAvailableEdges(GatewayId, includedNodes, candidates);

            while (candidates.Count > 0)
            {
                var candidate = candidates.Dequeue();

                // Skip nodes already in the tree.

                if (includedNodes.Contains(candidate.To) ||
                    !includedNodes.Contains(candidate.From) ||
                    !IsNodeAvailable(candidate.To))
                {
                    continue;
                }

                includedNodes.Add(candidate.To);
                selectedEdges.Add(new MeshMstEdgeDto(
                    candidate.From,
                    candidate.To,
                    candidate.Edge.PowerCost));
                totalPowerCost += candidate.Edge.PowerCost;

                EnqueueAvailableEdges(candidate.To, includedNodes, candidates);
            }

            var unreachableOnlineNodes = SensorStore.GetSensors()
                .Where(sensor => sensor.IsOnline && !includedNodes.Contains(sensor.MacAddress))
                .Select(sensor => sensor.MacAddress)
                .ToList();

            bool isComplete = unreachableOnlineNodes.Count == 0;
            var orderedNodes = includedNodes
                .OrderBy(id => string.Equals(id, GatewayId, StringComparison.OrdinalIgnoreCase) ? 0 : 1)
                .ThenBy(id => id, StringComparer.OrdinalIgnoreCase)
                .ToList();

            string message = isComplete
                ? "Minimum Spanning Tree calculated successfully using Prim's algorithm."
                : "A minimum spanning tree was calculated for the gateway-connected component. Some online nodes are unreachable because no available path connects them to the gateway.";

            return new MeshMinimumSpanningTreeDto(
                GatewayId,
                "Prim's Algorithm",
                orderedNodes,
                selectedEdges,
                Math.Round(totalPowerCost, 4),
                isComplete,
                unreachableOnlineNodes,
                message);
        }
    }

    // Queue links to new, available nodes.

    private void EnqueueAvailableEdges(
        string fromNode,
        HashSet<string> includedNodes,
        PriorityQueue<(Edge Edge, string From, string To), (double Cost, string From, string To)> candidates)
    {
        if (!_adjacency.TryGetValue(fromNode, out var edges))
            return;

        foreach (var edge in edges)
        {
            var toNode = string.Equals(edge.From, fromNode, StringComparison.OrdinalIgnoreCase)
                ? edge.To
                : edge.From;

            if (includedNodes.Contains(toNode) || !IsNodeAvailable(toNode))
                continue;

            var candidate = (Edge: edge, From: fromNode, To: toNode);
            candidates.Enqueue(candidate, (edge.PowerCost, fromNode, toNode));
        }
    }

    private List<string> BreadthFirstSearch(string start)
    {
        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { start };
        var queue = new Queue<string>();
        var order = new List<string>();
        queue.Enqueue(start);

        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            order.Add(current);
            if (!_adjacency.TryGetValue(current, out var edges))
                continue;

            foreach (var edge in edges)
            {
                var next = string.Equals(edge.From, current, StringComparison.OrdinalIgnoreCase)
                    ? edge.To : edge.From;
                if (visited.Contains(next) || !IsNodeAvailable(next))
                    continue;
                visited.Add(next);
                queue.Enqueue(next);
            }
        }
        return order;
    }

    private static bool IsNodeAvailable(string nodeId) =>
        IsGateway(nodeId) ||
        (SensorStore.TryGetSensor(nodeId, out var sensor) && sensor is not null && sensor.IsOnline);
}

//--------------------------------------End of file--------------------------------------//
