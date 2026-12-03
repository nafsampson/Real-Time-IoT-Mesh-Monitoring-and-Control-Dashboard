//--------------------------------------Start of file--------------------------------------//
// Summary: Records a device command, its previous and new states, and undo status.

namespace SmartX.Api.Models;

public class DeviceCommand
{
    public string Id { get; set; } = Guid.NewGuid().ToString();

    public string DeviceMacAddress { get; set; } = string.Empty;

    public string DeviceName { get; set; } = string.Empty;

    public string Command { get; set; } = string.Empty;

    // State restored by Undo

    public string PreviousState { get; set; } = string.Empty;

    public string NewState { get; set; } = string.Empty;

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public bool IsUndone { get; set; }

    // Connection history entries cannot be undone.

    public bool IsStatusChange { get; init; }
}

//--------------------------------------End of file--------------------------------------//
