//--------------------------------------Start of file--------------------------------------//
// Summary: Represents a registered device, its deployment, and its connectivity and control links.

namespace SmartX.Api.Models
{
    public class Sensor
    {
        public string Id { get; set; } = Guid.NewGuid().ToString();

        public string MacAddress { get; set; } = string.Empty;

        public string DeploymentLocation { get; set; } = string.Empty;

        public string Category { get; set; } = string.Empty;

        // Controls which actions are allowed.

        public string? ActuatorType { get; set; }
        // Optional relay that controls the meter's simulated load.

        public string? LinkedRelayMacAddress { get; set; }

        public bool IsOnline { get; set; } = true;
    }
}

//--------------------------------------End of file--------------------------------------//
