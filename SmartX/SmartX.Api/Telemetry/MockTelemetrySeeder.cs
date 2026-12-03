//--------------------------------------Start of file--------------------------------------//
// Summary: Generates sample telemetry for the ingestion and history workflows.

using SmartX.Api.Stores;
using SmartX.Api.Services;

namespace SmartX.Api.Telemetry;

public static class MockTelemetrySeeder
{
    public static object Seed(int count, CommandStreamService service)
    {
        var sensors = SensorStore.GetSensors()
            .Where(sensor => sensor.IsOnline && sensor.Category is "Environmental" or "Power Consumption")
            .ToList();

        if (sensors.Count == 0)
        {
            return new
            {
                total = 0,
                message = "No online measurement sensors are registered."
            };
        }

        var random = Random.Shared;
        var now = DateTime.UtcNow;

        var temperatureCount = 0;
        var powerCount = 0;

        var temperatureBatch =
            new List<TelemetryPacket<float>>();

        for (var i = 0; i < count; i++)
        {
            var sensor =
                sensors[i % sensors.Count];

            var timestamp = now.AddHours(-23.0 * i / Math.Max(1, count - 1));

            if (sensor.Category == "Environmental")
            {
                var temperature =
                    i % 25 == 0
                        ? random.NextSingle() * 7 + 35
                        : random.NextSingle() * 12 + 18;

                var packet =
                    new TelemetryPacket<float>
                    {
                        SensorMacAddress =
                            sensor.MacAddress,
                        Timestamp = timestamp,
                        MetricName = "Temperature",
                        Value = temperature,
                        Unit = "°C"
                    };

                service.IngestTelemetry(packet);
                temperatureBatch.Add(packet);
                temperatureCount++;

            }
            else
            {
                var power =
                    i % 40 == 0
                        ? random.Next(3000, 4500)
                        : random.Next(100, 2500);

                var packet =
                    new TelemetryPacket<int>
                    {
                        SensorMacAddress =
                            sensor.MacAddress,
                        Timestamp = timestamp,
                        MetricName = "Power",
                        Value = power,
                        Unit = "W"
                    };

                service.IngestTelemetry(packet);
                powerCount++;

            }
        }

        // Save the temperature batch.

        if (temperatureBatch.Count > 0)
        {
            TelemetryHistoryStore
                .AddTemperatureBatch(
                    temperatureBatch.ToArray());
        }

        return new
        {
            total = count,
            temperature = temperatureCount,
            power = powerCount,
            message =
                "Mock telemetry seeded successfully."
        };
    }
}

//--------------------------------------End of file--------------------------------------//
