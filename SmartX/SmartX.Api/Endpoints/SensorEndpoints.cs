//--------------------------------------Start of file--------------------------------------//
// Summary: Registers devices and manages their connectivity and linked relays.

using SmartX.Api.Services;
using SmartX.Api.Models;
using SmartX.Api.Stores;
using SmartX.Api.Validation;

namespace SmartX.Api.Endpoints;

public static class SensorEndpoints
{
    public static void MapSensorEndpoints(this WebApplication app)
    {
        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:01",
            DeploymentLocation = "Cape Town Facility",
            Category = "Environmental",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:02",
            DeploymentLocation = "Johannesburg Facility",
            Category = "Power Consumption",
            LinkedRelayMacAddress = "AA:BB:CC:DD:EE:04",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:03",
            DeploymentLocation = "Durban Facility",
            Category = "Actuator",
            ActuatorType = "Valve",
            IsOnline = false
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:04",
            DeploymentLocation = "Johannesburg Facility",
            Category = "Actuator",
            ActuatorType = "Relay",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:05",
            DeploymentLocation = "Cape Town Facility",
            Category = "Power Consumption",
            LinkedRelayMacAddress = "AA:BB:CC:DD:EE:06",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:06",
            DeploymentLocation = "Cape Town Facility",
            Category = "Actuator",
            ActuatorType = "Relay",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:07",
            DeploymentLocation = "Pretoria Facility",
            Category = "Environmental",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:08",
            DeploymentLocation = "Gqeberha Facility",
            Category = "Environmental",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:09",
            DeploymentLocation = "Bloemfontein Facility",
            Category = "Power Consumption",
            IsOnline = true
        });

        AddDemoSensor(new Sensor
        {
            MacAddress = "AA:BB:CC:DD:EE:10",
            DeploymentLocation = "East London Facility",
            Category = "Environmental",
            IsOnline = true
        });

        void AddDemoSensor(Sensor sensor)
        {
            if (SensorStore.AddSensor(sensor) && sensor.ActuatorType == "Relay")
                app.Services.GetRequiredService<CommandStreamService>().InitializeDemoDevice(sensor.MacAddress);
        }

        app.MapGet("/api/sensors", () =>
        {
            return Results.Ok(SensorStore.GetSensors());
        });

        app.MapPost("/api/sensors", (Sensor sensor) =>
        {
            if (string.IsNullOrWhiteSpace(sensor.MacAddress))
            {
                return Results.BadRequest(new
                {
                    message = "MAC address is required."
                });
            }

            if (!MacAddressValidator.TryNormalize(sensor.MacAddress, out var macAddress))
            {
                return Results.BadRequest(new
                {
                    message = "Enter a 12-digit hexadecimal MAC address, such as AA:BB:CC:DD:EE:04."
                });
            }

            if (string.IsNullOrWhiteSpace(sensor.DeploymentLocation))
            {
                return Results.BadRequest(new
                {
                    message = "Deployment location is required."
                });
            }

            if (string.IsNullOrWhiteSpace(sensor.Category))
            {
                return Results.BadRequest(new
                {
                    message = "Sensor category is required."
                });
            }

            sensor.DeploymentLocation = sensor.DeploymentLocation.Trim();
            sensor.Category = sensor.Category.Trim().ToUpperInvariant() switch
            {
                "ENVIRONMENTAL" => "Environmental",
                "POWER CONSUMPTION" => "Power Consumption",
                "ACTUATOR" => "Actuator",
                _ => ""
            };
            if (sensor.Category.Length == 0)
                return Results.BadRequest(new { message = "Choose Environmental, Power Consumption, or Actuator." });

            if (sensor.Category == "Actuator")
            {
                sensor.ActuatorType = sensor.ActuatorType?.Trim().ToUpperInvariant() switch
                {
                    "RELAY" => "Relay",
                    "VALVE" => "Valve",
                    _ => null
                };
                if (sensor.ActuatorType is null)
                    return Results.BadRequest(new { message = "Choose an actuator type: Relay or Valve." });
            }
            else
            {
                sensor.ActuatorType = null;
            }

            // Require the relay at the same location.

            if (!TryResolveRelay(sensor, sensor.LinkedRelayMacAddress, out var relayMac))
                return Results.BadRequest(new { message = "Select a relay at the same deployment location as the power meter." });

            sensor.LinkedRelayMacAddress = relayMac;
            sensor.MacAddress = macAddress;
            sensor.Id = Guid.NewGuid().ToString();
            // New devices start online.

            sensor.IsOnline = true;
            if (!SensorStore.AddSensor(sensor))
            {
                return Results.BadRequest(new
                {
                    message = "A sensor with this MAC address already exists."
                });
            }

            return Results.Created(
                $"/api/sensors/{sensor.Id}",
                sensor);
        });

        app.MapPut("/api/sensors/{macAddress}/relay", (string macAddress, RelayLink request) =>
        {
            if (!SensorStore.TryGetSensor(macAddress, out var sensor))
                return Results.NotFound(new { message = "Device not found." });
            if (sensor.Category != "Power Consumption" ||
                !TryResolveRelay(sensor, request.LinkedRelayMacAddress, out var relayMac))
                return Results.BadRequest(new { message = "Select a relay at the same deployment location as the power meter." });

            SensorStore.SetLinkedRelay(sensor.MacAddress, relayMac);
            return Results.NoContent();
        });

        app.MapGet("/api/sensors/disconnected", () =>
        {
            return Results.Ok(SensorStore.GetDisconnectedSensors());
        });

        app.MapPut(
            "/api/sensors/{macAddress}/status",
            (string macAddress, bool isOnline, CommandStreamService service) =>
            {
                if (!service.UpdateSensorStatus(macAddress, isOnline))
                    return Results.NotFound(new { message = "Sensor is not registered." });

                return Results.Ok(new
                {
                    message =
                        isOnline
                            ? "Sensor marked as online."
                            : "Sensor marked as offline."
                });
            });

        app.MapPost("/api/deployments/validate", (DeploymentNode deployment) =>
        {
            var isValid = DeploymentValidator.ValidateDeploymentTree(deployment);

            return Results.Ok(new
            {
                valid = isValid,
                message = isValid
                    ? "Deployment tree is valid."
                    : "Deployment tree contains an invalid configuration."
            });
        });
    }

    private sealed record RelayLink(string? LinkedRelayMacAddress);

    private static bool TryResolveRelay(Sensor meter, string? address, out string? relayMac)
    {
        relayMac = null;
        if (string.IsNullOrWhiteSpace(address)) return true;
        if (meter.Category != "Power Consumption" ||
            !MacAddressValidator.TryNormalize(address, out var normalized) ||
            !SensorStore.TryGetSensor(normalized, out var relay) ||
            relay.Category != "Actuator" || relay.ActuatorType != "Relay" ||
            !string.Equals(meter.DeploymentLocation, relay.DeploymentLocation, StringComparison.OrdinalIgnoreCase))
            return false;

        relayMac = relay.MacAddress;
        return true;
    }

}

//--------------------------------------End of file--------------------------------------//
