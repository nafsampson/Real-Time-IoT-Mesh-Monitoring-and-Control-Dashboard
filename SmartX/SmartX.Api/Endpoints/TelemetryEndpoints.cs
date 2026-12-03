//--------------------------------------Start of file--------------------------------------//
// Summary: Accepts telemetry and exposes simulation, seeding, and historical reading queries.

using SmartX.Api.Models;
using SmartX.Api.Stores;
using SmartX.Api.Services;
using SmartX.Api.Telemetry;
using static SmartX.Api.Models.SmartMeter;

namespace SmartX.Api.Endpoints;

public static class TelemetryEndpoints
{
    public static void MapTelemetryEndpoints(this WebApplication app)
    {
        app.MapPost("/api/telemetry/simulate",
            (SimulationRequest request, CommandStreamService service) =>
            {
                if (string.IsNullOrWhiteSpace(request.SensorMacAddress))
                    return InvalidReading();

                var (reading, error, alert, alertCreated) = service.SimulateTelemetry(request.SensorMacAddress, request.TriggerAlert);
                return reading is null ? Results.BadRequest(new { message = error }) : Results.Ok(new
                {
                    reading.SensorMacAddress, reading.MetricName, reading.Value, reading.Unit,
                    reading.Timestamp, reading.IsOutOfRange, alert, alertCreated
                });
            });

        app.MapPost("/api/telemetry/temperature",
            (TelemetryPacket<float> packet, CommandStreamService service) =>
            {
                if (!CommandStreamService.IsValidTelemetry(packet.SensorMacAddress, packet.MetricName))
                    return InvalidReading();

                service.IngestTelemetry(packet);
                return Results.Ok(new { message = "Temperature telemetry received.", packet });
            });

        app.MapPost("/api/telemetry/power",
            (TelemetryPacket<int> packet, CommandStreamService service) =>
            {
                if (!CommandStreamService.IsValidTelemetry(packet.SensorMacAddress, packet.MetricName))
                    return InvalidReading();

                service.IngestTelemetry(packet);
                return Results.Ok(new { message = "Power telemetry received.", packet });
            });

        app.MapPost("/api/telemetry/switch",
            (TelemetryPacket<bool> packet, CommandStreamService service) =>
            {
                if (!CommandStreamService.IsValidTelemetry(packet.SensorMacAddress, packet.MetricName))
                    return InvalidReading();

                service.IngestTelemetry(packet);
                return Results.Ok(new { message = "Switch telemetry received.", packet });
            });

        app.MapPost("/api/telemetry/temperature/batch",
            (TelemetryPacket<float>[] batch, CommandStreamService service) =>
            {
                if (batch.Any(packet => packet is null ||
                    !CommandStreamService.IsValidTelemetry(packet.SensorMacAddress, packet.MetricName)))
                    return InvalidReading();

                foreach (var packet in batch)
                    service.IngestTelemetry(packet);

                TelemetryHistoryStore.AddTemperatureBatch(batch);
                return Results.Ok(new { message = "Temperature batch received.", readings = batch.Length });
            });

        app.MapPost("/api/telemetry/power/aggregate",
            (AggregateMetersRequest request) =>
            {
                var meter3 = request.Meter1 + request.Meter2;

                return Results.Ok(new
                {
                    message = "Power readings aggregated successfully.",
                    meter1 = request.Meter1,
                    meter2 = request.Meter2,
                    total = meter3
                });
            });

        app.MapPost("/api/telemetry/seed",
            (SeedTelemetryRequest request, CommandStreamService service) =>
            {
                if (request.Count < 1 || request.Count > 10000)
                {
                    return Results.BadRequest(new
                    {
                        message = "Count must be between 1 and 10000."
                    });
                }

                var result = MockTelemetrySeeder.Seed(request.Count, service);

                return Results.Ok(result);
            });

        app.MapGet("/api/telemetry",
            () =>
            {
                return Results.Ok(TelemetryStore.GetAll());
            });

        app.MapGet("/api/telemetry/temperature/batches",
            () =>
            {
                return Results.Ok(
                    TelemetryHistoryStore.GetTemperatureBatches());
            });

        app.MapGet("/api/telemetry/history/latest",
            (TelemetryAvlTree historyTree) => Results.Ok(historyTree.GetLatest()));

        // Search an inclusive UTC time range.

        app.MapGet("/api/telemetry/history/range",
            (DateTimeOffset start, DateTimeOffset end, int? limit, string? sensorMacAddress, int? offset, TelemetryAvlTree historyTree) =>
            {
                if (start > end)
                {
                    return Results.BadRequest(new
                    {
                        message = "The start time must be earlier than or equal to the end time."
                    });
                }

                var requestedLimit = limit ?? 200;
                if (requestedLimit is < 1 or > 500)
                    return Results.BadRequest(new { message = "Limit must be between 1 and 500." });

                if (offset is < 0)
                    return Results.BadRequest(new { message = "Offset must be non-negative." });

                // Read one extra result to detect another page.

                var readings = historyTree.GetRange(start.UtcDateTime, end.UtcDateTime, requestedLimit + 1,
                    string.IsNullOrWhiteSpace(sensorMacAddress) ? null : sensorMacAddress.Trim(), offset ?? 0);
                var truncated = readings.Count > requestedLimit;
                if (truncated)
                    readings.RemoveAt(0);

                return Results.Ok(new
                {
                    start,
                    end,
                    count = readings.Count,
                    truncated,
                    readings
                });
            });

        app.MapGet("/api/telemetry/history/stats",
            (TelemetryAvlTree historyTree) => Results.Ok(new
            {
                readingCount = historyTree.Count,
                distinctTimestamps = historyTree.DistinctTimestampCount,
                treeHeight = historyTree.TreeHeight
            }));
    }

    public sealed record SimulationRequest(string SensorMacAddress, bool TriggerAlert);

    private static IResult InvalidReading() =>
        Results.BadRequest(new { message = "A registered sensor and metric name are required." });
}

//--------------------------------------End of file--------------------------------------//
