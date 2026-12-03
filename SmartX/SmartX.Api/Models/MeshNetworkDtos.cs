//--------------------------------------Start of file--------------------------------------//
// Summary: Defines response models for topology, routes, reachability, and spanning trees.

namespace SmartX.Api.Models;

public sealed record MeshNodeDto(
    string Id,
    string Label,
    string Category,
    bool IsOnline,
    bool IsGateway);

public sealed record MeshEdgeDto(
    string FromMacAddress,
    string ToMacAddress,
    double PowerCost,
    bool IsAvailable);

public sealed record MeshTopologyDto(
    string GatewayId,
    IReadOnlyList<MeshNodeDto> Nodes,
    IReadOnlyList<MeshEdgeDto> Connections);

public sealed record MeshRouteDto(
    string GatewayId,
    string DestinationMacAddress,
    bool IsReachable,
    int HopCount,
    IReadOnlyList<string> Path,
    string Message);

// Separate unreachable and offline devices.

public sealed record MeshReachabilityDto(
    string GatewayId,
    IReadOnlyList<string> ReachableNodes,
    IReadOnlyList<string> UnreachableOnlineNodes,
    IReadOnlyList<string> OfflineNodes);

public sealed record MeshMstEdgeDto(
    string FromMacAddress,
    string ToMacAddress,
    double PowerCost);

public sealed record MeshMinimumSpanningTreeDto(
    string GatewayId,
    string Algorithm,
    IReadOnlyList<string> IncludedNodes,
    IReadOnlyList<MeshMstEdgeDto> SelectedConnections,
    double TotalPowerCost,
    bool IsComplete,
    IReadOnlyList<string> UnreachableOnlineNodes,
    string Message);

//--------------------------------------End of file--------------------------------------//
