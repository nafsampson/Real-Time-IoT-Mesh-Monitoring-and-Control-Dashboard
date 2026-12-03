//--------------------------------------Start of file--------------------------------------//
// Summary: Classifies threshold-crossing readings and supplies their alert details.

using System.Globalization;

namespace SmartX.Api.Telemetry;

internal static class TelemetryAlertRules
{
    public static (string Type, string Severity, string Description)? Classify(string metricName, string value)
    {
        if (!double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var number))
            return null;

        return metricName.ToLowerInvariant() switch
        {
            "temperature" when number >= 35 => ("Temperature", "High", "High temperature detected"),
            // Check critical power before high power.

            "power" when number >= 3500 => ("Power", "Critical", "Critical power spike detected"),
            "power" when number >= 3000 => ("Power", "High", "High power usage detected"),
            "moisture" when number < 20 => ("Moisture", "Critical", "Critical moisture level detected"),
            _ => null
        };
    }
}

//--------------------------------------End of file--------------------------------------//
