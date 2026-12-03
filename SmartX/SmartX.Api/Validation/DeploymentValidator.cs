//--------------------------------------Start of file--------------------------------------//
// Summary: Checks deployment nodes and their nested structure.

using SmartX.Api.Models;

namespace SmartX.Api.Validation;

public static class DeploymentValidator
{
    public static bool ValidateDeploymentTree(
        DeploymentNode node)
    {
        if (string.IsNullOrWhiteSpace(node.Name))
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(node.Type))
        {
            return false;
        }

        if (!node.IsConfigured)
        {
            return false;
        }

        foreach (var child in node.Children)
        {
            // Reject invalid child nodes.

            if (!ValidateDeploymentTree(child))
            {
                return false;
            }
        }

        return true;
    }
}

//--------------------------------------End of file--------------------------------------//
