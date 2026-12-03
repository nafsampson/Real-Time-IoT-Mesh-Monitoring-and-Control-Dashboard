//--------------------------------------Start of file--------------------------------------//
// Summary: Represents a sensor alert with severity and resolution information.

namespace SmartX.Api.Models;

public record DashboardAlert
{
    public string Id { get; set; } = Guid.NewGuid().ToString();

    public string SensorMacAddress { get; set; } = string.Empty;

    public string Type { get; set; } = string.Empty;

    public string Severity { get; set; } = string.Empty;

    public string Message { get; set; } = string.Empty;

    // Active alerts have no resolution timestamp.

    public DateTime? ResolvedAt { get; init; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

//--------------------------------------End of file--------------------------------------//
