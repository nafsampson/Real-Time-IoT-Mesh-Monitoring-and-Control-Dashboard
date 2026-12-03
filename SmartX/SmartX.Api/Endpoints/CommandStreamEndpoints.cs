//--------------------------------------Start of file--------------------------------------//
// Summary: Exposes command execution, telemetry ingestion, priority alerts, and recommendations.

using SmartX.Api.Models;
using SmartX.Api.Services;
using SmartX.Api.Telemetry;

namespace SmartX.Api.Endpoints;

/// <summary>
/// Exposes command-stream API endpoints under /api/command-stream/... 
/// including status, telemetry streaming and seeding, priority alerts, 
/// command execution and undo history, device states, and recommendation searches.
/// </summary>
public static class CommandStreamEndpoints
{
    public static void MapCommandStreamEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/command-stream");

        group.MapGet("/status", (CommandStreamService service) =>
        {
            return Results.Ok(service.GetStatus());
        });

        group.MapPost("/telemetry",
            (CommandStreamTelemetry packet, CommandStreamService service) =>
            {
                if (string.IsNullOrWhiteSpace(packet.SensorMacAddress) ||
                    string.IsNullOrWhiteSpace(packet.MetricName) ||
                    string.IsNullOrWhiteSpace(packet.Value))
                {
                    return Results.BadRequest(new
                    {
                        message = "Sensor MAC address, metric name and value are required."
                    });
                }

                if (!CommandStreamService.IsValidTelemetry(packet.SensorMacAddress, packet.MetricName))
                    return Results.BadRequest(new { message = "Sensor is not registered." });

                service.IngestTelemetry(packet);

                return Results.Ok(new
                {
                    message = "Telemetry recorded.",
                    packet
                });
            });

        group.MapPost("/seed",
            (SeedTelemetryRequest request, CommandStreamService service) =>
            {
                if (request.Count < 1 || request.Count > 10000)
                {
                    return Results.BadRequest(new
                    {
                        message = "Count must be between 1 and 10000."
                    });
                }

                var result = CommandStreamTelemetrySeeder.Seed(
                    request.Count,
                    service);

                return Results.Ok(result);
            });

        group.MapPost("/alerts",
            (DashboardAlert alert, CommandStreamService service) =>
            {
                if (string.IsNullOrWhiteSpace(alert.SensorMacAddress) ||
                    string.IsNullOrWhiteSpace(alert.Type) ||
                    string.IsNullOrWhiteSpace(alert.Severity))
                {
                    return Results.BadRequest(new
                    {
                        message = "Sensor MAC address, type and severity are required."
                    });
                }

                alert = alert with { Id = Guid.NewGuid().ToString(), ResolvedAt = null };
                var added = service.AddAlert(alert);

                return added
                    ? Results.Accepted(value: new
                    {
                        message = "Alert added to the priority queue.",
                        alert
                    })
                    : Results.Ok(new
                    {
                        message = "This device error is already active."
                    });
            });

        // Resolve the issue separately from acknowledging it.

        group.MapGet("/alerts/active", (CommandStreamService service) =>
            Results.Ok(service.GetActiveAlerts()));

        group.MapPost("/alerts/resolve",
            (ResolveAlertRequest request, CommandStreamService service) =>
            {
                if (string.IsNullOrWhiteSpace(request.SensorMacAddress) ||
                    string.IsNullOrWhiteSpace(request.Type))
                {
                    return Results.BadRequest(new
                    {
                        message = "Sensor MAC address and alert type are required."
                    });
                }

                var resolved = service.ResolveActiveError(
                    request.SensorMacAddress,
                    request.Type);

                return resolved
                    ? Results.Ok(new
                    {
                        message = "Active error resolved successfully.",
                        request.SensorMacAddress,
                        request.Type
                    })
                    : Results.NotFound(new
                    {
                        message = "No matching active error was found."
                    });
            });

        group.MapPost("/next-alert", (CommandStreamService service) =>
        {
            var alert = service.ProcessNextPriorityAlert();

            return alert is null
                ? Results.NoContent()
                : Results.Ok(alert);
        });

        group.MapPost("/alerts/{id}/acknowledge", (string id, CommandStreamService service) =>
        {
            var alert = service.ProcessNextPriorityAlert(id);
            return alert is null
                ? Results.Conflict(new { message = "The next alert changed. Review the updated queue." })
                : Results.Ok(alert);
        });

        group.MapPost("/commands",
            (CommandRequest request, CommandStreamService service) =>
            {
                var result = service.ExecuteCommand(request);

                return result.Success
                    ? Results.Ok(new
                    {
                        message = result.Message,
                        command = result.Command
                    })
                    : Results.BadRequest(new
                    {
                        message = result.Message
                    });
            });

        // Undo the most recent operating command.

        group.MapPost("/commands/undo", (CommandStreamService service) =>
        {
            var result = service.UndoLastCommand();

            return result.Success
                ? Results.Ok(new
                {
                    message = result.Message,
                    command = result.Command
                })
                : Results.BadRequest(new
                {
                    message = result.Message
                });
        });

        group.MapGet("/commands/history", (CommandStreamService service) =>
        {
            return Results.Ok(service.GetCommandHistory());
        });

        group.MapGet("/devices/states", (CommandStreamService service) =>
            Results.Ok(service.GetDeviceStates()));

        group.MapGet("/devices/{macAddress}/state",
            (string macAddress, CommandStreamService service) =>
            {
                if (service.FindDevice(macAddress) is null)
                {
                    return Results.NotFound(new
                    {
                        message = "Device not found."
                    });
                }

                return Results.Ok(new
                {
                    macAddress,
                    state = service.GetDeviceState(macAddress)
                });
            });

        group.MapGet("/telemetry/history",
            (CommandStreamService service) =>
            {
                return Results.Ok(service.GetHistoricalTelemetry());
            });

        group.MapGet("/alerts/priority-queue",
            (CommandStreamService service) =>
            {
                return Results.Ok(service.GetQueuedPriorityAlerts());
            });

        // Recommendations and search

        group.MapPost("/searches",
            (SearchActivity request, CommandStreamService service) =>
            {
                if (string.IsNullOrWhiteSpace(request.Query))
                {
                    return Results.BadRequest(new
                    {
                        message = "A search query is required."
                    });
                }

                var search = service.RecordSearch(request.Query);

                return Results.Created(
                    "/api/command-stream/searches",
                    search);
            });

        group.MapGet("/searches/history",
            (CommandStreamService service) =>
            {
                return Results.Ok(service.GetSearchHistory());
            });

        group.MapGet("/recommendations",
            (CommandStreamService service) =>
            {
                return Results.Ok(service.GetSuggestedActions());
            });
    }
}

//--------------------------------------End of file--------------------------------------//
