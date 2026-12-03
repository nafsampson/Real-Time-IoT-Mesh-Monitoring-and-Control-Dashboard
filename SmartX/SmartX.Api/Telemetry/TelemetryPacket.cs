//--------------------------------------Start of file--------------------------------------//
// Summary: Defines a typed telemetry reading with a sensor, timestamp, metric, value, and unit.

namespace SmartX.Api.Telemetry;

public class TelemetryPacket<T>
{
    public string SensorMacAddress { get; set; } = string.Empty;

    public DateTime Timestamp { get; set; } = DateTime.UtcNow;

    public string MetricName { get; set; } = string.Empty;

    // Typed reading value

    public T Value { get; set; } = default!;

    public string Unit { get; set; } = string.Empty;
}

//--------------------------------------End of file--------------------------------------//
