//--------------------------------------Start of file--------------------------------------//
// Summary: Defines the details needed to identify an alert for resolution.

namespace SmartX.Api.Models;

public class ResolveAlertRequest
{
    public string SensorMacAddress { get; set; } = string.Empty;

    // Pair with the sensor address to find the issue.

    public string Type { get; set; } = string.Empty;
}

//--------------------------------------End of file--------------------------------------//
