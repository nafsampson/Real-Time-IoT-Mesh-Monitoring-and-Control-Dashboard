//--------------------------------------Start of file--------------------------------------//
// Summary: Represents a node in a hierarchical device deployment.

namespace SmartX.Api.Models;

public class DeploymentNode
{
    public string Name { get; set; } = string.Empty;

    public string Type { get; set; } = string.Empty;

    public bool IsConfigured { get; set; }

    // Child nodes are validated recursively.

    public List<DeploymentNode> Children { get; set; } = new();
}

//--------------------------------------End of file--------------------------------------//
