//--------------------------------------Start of file--------------------------------------//
// Summary: Defines the target device and requested operating command.

namespace SmartX.Api.Models;

public class CommandRequest
{
    public string DeviceMacAddress { get; set; } = string.Empty;

    // Allowed actions depend on actuator type.

    public string Command { get; set; } = string.Empty;
}

//--------------------------------------End of file--------------------------------------//
