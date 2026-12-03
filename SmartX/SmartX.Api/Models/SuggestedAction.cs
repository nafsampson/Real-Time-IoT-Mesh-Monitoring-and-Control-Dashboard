//--------------------------------------Start of file--------------------------------------//
// Summary: Represents a recommendation shown to an operator.

namespace SmartX.Api.Models;

public class SuggestedAction
{
    // Related alert ID

    public string AlertId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public string NextStep { get; set; } = string.Empty;
    public string? Context { get; set; }
    public string Priority { get; set; } = "Medium";
    public string? DeviceMacAddress { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

//--------------------------------------End of file--------------------------------------//
