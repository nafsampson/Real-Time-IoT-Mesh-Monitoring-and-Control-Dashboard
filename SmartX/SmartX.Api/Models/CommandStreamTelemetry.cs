//--------------------------------------Start of file--------------------------------------//
// Summary: Represents a reading handled by the command stream.

using SmartX.Api.Telemetry;

namespace SmartX.Api.Models;

public class CommandStreamTelemetry
{
    public string SensorMacAddress { get; set; } = string.Empty;

    public string MetricName { get; set; } = string.Empty;

    public string Value { get; set; } = string.Empty;

    public string Unit { get; set; } = string.Empty;

    // Use the same thresholds as alerts.

    public bool IsOutOfRange => TelemetryAlertRules.Classify(MetricName, Value) is not null;
    public DateTime Timestamp { get; set; } = DateTime.UtcNow;
}

//--------------------------------------End of file--------------------------------------//
