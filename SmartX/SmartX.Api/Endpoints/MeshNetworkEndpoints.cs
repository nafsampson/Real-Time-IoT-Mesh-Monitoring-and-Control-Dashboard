//--------------------------------------Start of file--------------------------------------//
// Summary: Exposes network topology, reachability, route search, and mesh connection management.

using SmartX.Api.Models;
using SmartX.Api.Services;

namespace SmartX.Api.Endpoints;

public static class MeshNetworkEndpoints
{
    public static void MapMeshNetworkEndpoints(this WebApplication app)
    {
        // Read the network from one snapshot.

        app.MapGet("/api/network/snapshot", (string? destination, MeshNetworkService network) =>
            Results.Ok(network.GetSnapshot(destination)));

        app.MapGet("/api/network/topology", (MeshNetworkService network) =>
            Results.Ok(network.GetTopology()));

        app.MapGet("/api/network/reachability", (MeshNetworkService network) =>
            Results.Ok(network.GetReachability()));

        app.MapGet("/api/network/mst", (MeshNetworkService network) =>
            Results.Ok(network.GetMinimumSpanningTree()));

        app.MapGet("/api/network/minimum-spanning-tree", (MeshNetworkService network) =>
            Results.Ok(network.GetMinimumSpanningTree()));

        app.MapGet("/api/network/route/{macAddress}",
            (string macAddress, MeshNetworkService network) =>
            {
                var route = network.FindRoute(macAddress);
                return route.Message == "Sensor is not registered."
                    ? Results.NotFound(route)
                    : Results.Ok(route);
            });

        app.MapPost("/api/network/connections",
            (MeshConnectionRequest request, MeshNetworkService network) =>
            {
                if (!network.TryAddConnection(
                    request.FromMacAddress,
                    request.ToMacAddress,
                    request.PowerCost,
                    out var error))
                {
                    return Results.BadRequest(new { message = error });
                }

                return Results.Created("/api/network/topology", network.GetTopology());
            });

        app.MapDelete("/api/network/connections",
            (string fromMacAddress, string toMacAddress, MeshNetworkService network) =>
            {
                return network.TryRemoveConnection(fromMacAddress, toMacAddress)
                    ? Results.Ok(new { message = "Mesh connection removed." })
                    : Results.NotFound(new { message = "Mesh connection was not found." });
            });
    }
}

//--------------------------------------End of file--------------------------------------//
