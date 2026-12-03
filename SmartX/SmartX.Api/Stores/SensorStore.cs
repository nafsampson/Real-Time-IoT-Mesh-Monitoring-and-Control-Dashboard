//--------------------------------------Start of file--------------------------------------//
// Summary: Keeps the thread-safe in-memory registry of devices.

using System.Diagnostics.CodeAnalysis;
using SmartX.Api.Models;

namespace SmartX.Api.Stores;

public static class SensorStore
{
    private static readonly object Sync = new();
    private static readonly Dictionary<string, Sensor> Sensors = new(StringComparer.OrdinalIgnoreCase);

    public static bool AddSensor(Sensor sensor)
    {
        lock (Sync)
            return Sensors.TryAdd(sensor.MacAddress, Copy(sensor));
    }

    public static bool TryGetSensor(string macAddress, [NotNullWhen(true)] out Sensor? sensor)
    {
        lock (Sync)
        {
            sensor = Sensors.TryGetValue(macAddress, out var stored) ? Copy(stored) : null;
            return sensor is not null;
        }
    }

    public static void UpdateSensorStatus(string macAddress, bool isOnline)
    {
        lock (Sync)
        {
            if (!Sensors.TryGetValue(macAddress, out var sensor))
                return;

            sensor.IsOnline = isOnline;
        }
    }

    public static void SetLinkedRelay(string macAddress, string? relayMacAddress)
    {
        lock (Sync)
            Sensors[macAddress].LinkedRelayMacAddress = relayMacAddress;
    }

    public static List<Sensor> GetSensors()
    {
        lock (Sync)
            return Sensors.Values.Select(Copy).ToList();
    }

    public static HashSet<string> GetDisconnectedSensors()
    {
        lock (Sync)
            return Sensors.Values.Where(sensor => !sensor.IsOnline)
                .Select(sensor => sensor.MacAddress).ToHashSet(StringComparer.OrdinalIgnoreCase);
    }

    // Protect the registry from outside changes.

    private static Sensor Copy(Sensor sensor) => new()
    {
        Id = sensor.Id,
        MacAddress = sensor.MacAddress,
        DeploymentLocation = sensor.DeploymentLocation,
        Category = sensor.Category,
        ActuatorType = sensor.ActuatorType,
        LinkedRelayMacAddress = sensor.LinkedRelayMacAddress,
        IsOnline = sensor.IsOnline
    };
}

//--------------------------------------End of file--------------------------------------//
