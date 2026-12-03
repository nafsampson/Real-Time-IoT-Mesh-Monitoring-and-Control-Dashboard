//--------------------------------------Start of file--------------------------------------//
// Summary: Generates demo readings for the command stream and exercises its alert rules.


using System.Globalization;
using SmartX.Api.Models;
using SmartX.Api.Services;
using SmartX.Api.Stores;

namespace SmartX.Api.Telemetry;

public static class CommandStreamTelemetrySeeder
{
    public static object Seed(
        int count,
        CommandStreamService service)
    {
        if (count < 1 || count > 10000)
        {
            throw new ArgumentOutOfRangeException(
                nameof(count),
                "Count must be between 1 and 10000.");
        }

        var sensors = SensorStore.GetSensors()
            .Where(sensor => sensor.IsOnline && sensor.Category is "Environmental" or "Power Consumption")
            .ToList();

        if (sensors.Count == 0)
        {
            return new
            {
                success = false,
                message = "No online measurement sensors are registered.",
                generated = 0,
                alertsCreated = 0
            };
        }

        var random = Random.Shared;
        var now = DateTime.UtcNow;
        var temperatureCount = 0;
        var powerCount = 0;
        var moistureCount = 0;
        var alertsCreated = 0;

        for (var i = 0; i < count; i++)
        {
            var sensor = sensors[i % sensors.Count];

            var metricType = sensor.Category == "Power Consumption" ? 1
                : (i / sensors.Count) % 2 == 0 ? 0 : 2;
            var timestamp = now.AddHours(-167.0 * i / Math.Max(1, count - 1));

            string metricName;
            string value;
            string unit;

            switch (metricType)
            {
                case 0:
                    {
                        // Occasionally simulate an abnormal temperature.

                        var temperature = i % 20 == 0
                            ? random.Next(400, 501) / 10.0
                            : random.Next(180, 351) / 10.0;

                        metricName = "Temperature";
                        value = temperature.ToString(
                            "F1", CultureInfo.InvariantCulture);
                        unit = "°C";
                        temperatureCount++;

                        break;
                    }

                case 1:
                    {
                        // Simulate occasional power spikes.

                        var power = i % 20 == 1
                            ? random.Next(3500, 4501)
                            : random.Next(100, 2501);

                        metricName = "Power";
                        value = power.ToString(
                            CultureInfo.InvariantCulture);
                        unit = "W";
                        powerCount++;

                        break;
                    }

                default:
                    {
                        // Low moisture readings test recommendations.

                        var moisture = i == sensors.Count || i % 20 == 2
                            ? random.Next(5, 16)
                            : random.Next(20, 81);

                        metricName = "Moisture";
                        value = moisture.ToString(
                            CultureInfo.InvariantCulture);
                        unit = "%";
                        moistureCount++;

                        break;
                    }

            }

            var packet = new CommandStreamTelemetry
            {
                SensorMacAddress = sensor.MacAddress,
                MetricName = metricName,
                Value = value,
                Unit = unit,
                Timestamp = timestamp
            };

            // Count newly raised alerts.

            if (service.IngestTelemetry(packet))
                alertsCreated++;
        }

        return new
        {
            success = true,
            message = "Command-stream telemetry seeded successfully.",
            generated = count,
            temperature = temperatureCount,
            power = powerCount,
            moisture = moistureCount,
            alertsCreated,
            devicesUsed = sensors.Count
        };
    }
}

//--------------------------------------End of file--------------------------------------//
