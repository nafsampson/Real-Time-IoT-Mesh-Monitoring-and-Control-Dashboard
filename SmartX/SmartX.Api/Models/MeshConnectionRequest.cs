//--------------------------------------Start of file--------------------------------------//
// Summary: Defines the two endpoints and power cost of a mesh connection.

namespace SmartX.Api.Models;

public sealed class MeshConnectionRequest
{
    public string FromMacAddress { get; set; } = string.Empty;
    public string ToMacAddress { get; set; } = string.Empty;
    // Link weight used by the spanning tree

    public double PowerCost { get; set; }
}

//--------------------------------------End of file--------------------------------------//
