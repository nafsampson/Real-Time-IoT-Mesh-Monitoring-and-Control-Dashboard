//--------------------------------------Start of file--------------------------------------//
// Summary: Represents a timestamped reading returned by telemetry history queries.

using SmartX.Api.Telemetry;

namespace SmartX.Api.Models;

/// <summary>
/// A representation of a sensor reading for historical queries.
/// </summary>
public sealed class HistoricalTelemetryReading
{
    public string SensorMacAddress { get; set; } = string.Empty;
    public string MetricName { get; set; } = string.Empty;
    public string Value { get; set; } = string.Empty;
    public string Unit { get; set; } = string.Empty;
    // Check the original value against alert thresholds.

    public bool IsOutOfRange => TelemetryAlertRules.Classify(MetricName, Value) is not null;
    public DateTime Timestamp { get; set; }
}

//--------------------------------------End of file--------------------------------------//
