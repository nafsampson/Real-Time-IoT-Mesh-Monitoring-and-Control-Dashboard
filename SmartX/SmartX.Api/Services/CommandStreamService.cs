//--------------------------------------Start of file--------------------------------------//
// Summary: Coordinates telemetry recording, alert handling, device commands, undo, and recommendations.

using System.Globalization;
using SmartX.Api.Models;
using SmartX.Api.Telemetry;
using SmartX.Api.Stores;

namespace SmartX.Api.Services;

/// <summary>
/// Core service managing real time device telemetry, priority alerts, command execution history with undo support, historical logs, and predictive engine insights.
/// </summary>
public class CommandStreamService(TelemetryAvlTree historyTree, MeshNetworkService network)
{
    private readonly object _lock = new();

    // Lower numbers mean higher priority.

    private readonly PriorityQueue<DashboardAlert, (int Severity, long Arrival)> _priorityAlerts = new();
    private long _alertArrival;

    // Undo the newest command first.

    private readonly Stack<DeviceCommand> _commandHistory = new();

    // Logs are kept in timestamp order.

    private readonly SortedDictionary<DateTime, List<CommandStreamTelemetry>>
        _historicalLogs = new();

    // Tracks unique active error identifiers.

    private readonly Dictionary<string, DashboardAlert> _activeErrors =
        new(StringComparer.OrdinalIgnoreCase);

    // Device states by MAC address

    private readonly Dictionary<string, string> _deviceStates =
        new(StringComparer.OrdinalIgnoreCase);

    // Command and connection history

    private readonly List<DeviceCommand> _allCommands = new();

    // Search history

    private readonly List<SearchActivity> _searchHistory = new();

    public static bool IsValidTelemetry(string? macAddress, string? metricName) =>
        !string.IsNullOrWhiteSpace(macAddress) &&
        !string.IsNullOrWhiteSpace(metricName) &&
        SensorStore.TryGetSensor(macAddress.Trim(), out _);

    public void IngestTelemetry<T>(TelemetryPacket<T> packet)
    {
        var reading = new CommandStreamTelemetry
        {
            SensorMacAddress = packet.SensorMacAddress,
            MetricName = packet.MetricName,
            Value = Convert.ToString(packet.Value, CultureInfo.InvariantCulture) ?? "",
            Unit = packet.Unit,
            Timestamp = packet.Timestamp
        };
        NormalizeReading(reading);
        packet.SensorMacAddress = reading.SensorMacAddress;
        packet.MetricName = reading.MetricName;
        packet.Timestamp = reading.Timestamp;
        RecordReading(reading, packet);
    }

    public bool IngestTelemetry(CommandStreamTelemetry packet)
    {
        NormalizeReading(packet);
        return RecordReading(packet, packet);
    }

    public (CommandStreamTelemetry? Reading, string? Error, DashboardAlert? Alert, bool AlertCreated) SimulateTelemetry(string macAddress, bool triggerAlert)
    {
        lock (_lock)
        {
            if (!SensorStore.TryGetSensor(macAddress.Trim(), out var sensor))
                return (null, "Select a registered sensor.", null, false);

            if (!sensor.IsOnline)
                return (null, "This sensor is offline.", null, false);

            var category = sensor.Category.ToUpperInvariant();
            // Unlinked meters simulate independently.

            var powerIsOff = category == "POWER CONSUMPTION" && sensor.LinkedRelayMacAddress is { } relayMac
                && GetDeviceState(relayMac) != "On";
            if (powerIsOff && triggerAlert)
                return (null, "Turn the linked relay on in Commands before simulating a power spike.", null, false);

            var (metric, value, unit) = category switch
            {
                "ENVIRONMENTAL" => ("Temperature", Random.Shared.Next(triggerAlert ? 355 : 180, triggerAlert ? 411 : 321) / 10.0, "°C"),
                "POWER CONSUMPTION" when powerIsOff => ("Power", 0.0, "W"),
                "POWER CONSUMPTION" => ("Power", (double)Random.Shared.Next(triggerAlert ? 3500 : 500, triggerAlert ? 5001 : 2501), "W"),
                _ => ("", 0.0, "")
            };

            if (metric.Length == 0)
                return (null, "This device does not support simulated measurements.", null, false);

            var reading = new CommandStreamTelemetry
            {
                SensorMacAddress = sensor.MacAddress,
                MetricName = metric,
                Value = value.ToString(CultureInfo.InvariantCulture),
                Unit = unit,
                Timestamp = DateTime.UtcNow
            };
            // Process simulated readings immediately.

            var created = RecordReading(reading, reading);
            DashboardAlert? alert = null;
            if (triggerAlert && TelemetryAlertRules.Classify(metric, reading.Value) is { } classification)
                _activeErrors.TryGetValue(CreateActiveErrorKey(sensor.MacAddress, classification.Type), out alert);
            return (reading, null, alert, created);
        }
    }

    private static void NormalizeReading(CommandStreamTelemetry packet)
    {
        if (!SensorStore.TryGetSensor(packet.SensorMacAddress.Trim(), out var sensor))
            throw new ArgumentException("Sensor is not registered.", nameof(packet));

        packet.SensorMacAddress = sensor.MacAddress;
        packet.MetricName = packet.MetricName.Trim();
        packet.Timestamp = packet.Timestamp.ToUniversalTime();
    }

    private bool RecordReading(CommandStreamTelemetry packet, object original)
    {
        lock (_lock)
        {
            historyTree.Add(new HistoricalTelemetryReading
            {
                SensorMacAddress = packet.SensorMacAddress,
                MetricName = packet.MetricName,
                Value = packet.Value,
                Unit = packet.Unit,
                Timestamp = packet.Timestamp
            });
            TelemetryStore.Add(original);

            if (!_historicalLogs.TryGetValue(packet.Timestamp, out var entries))
            {
                entries = new List<CommandStreamTelemetry>();
                _historicalLogs[packet.Timestamp] = entries;
            }

            entries.Add(packet);
            return CheckReadingAlert(packet);
        }
    }

    private bool CheckReadingAlert(CommandStreamTelemetry reading)
    {
        if (TelemetryAlertRules.Classify(reading.MetricName, reading.Value) is not { } classification)
            return false;

        var (type, severity, description) = classification;
        return AddAlert(new DashboardAlert
        {
            SensorMacAddress = reading.SensorMacAddress,
            Type = type,
            Severity = severity,
            Message = $"{description}: {reading.Value} {reading.Unit}".TrimEnd(),
            CreatedAt = reading.Timestamp
        });
    }

    public bool UpdateSensorStatus(string macAddress, bool isOnline)
    {
        lock (_lock)
        {
            if (!SensorStore.TryGetSensor(macAddress.Trim(), out var sensor))
                return false;

            if (sensor.IsOnline == isOnline)
                return true;

            network.UpdateSensorStatus(sensor.MacAddress, isOnline);
            _allCommands.Add(new DeviceCommand
            {
                DeviceMacAddress = sensor.MacAddress,
                DeviceName = GetDeviceName(sensor),
                Command = isOnline ? "Mark online" : "Mark offline",
                PreviousState = sensor.IsOnline ? "Online" : "Offline",
                NewState = isOnline ? "Online" : "Offline",
                IsStatusChange = true
            });

            var alert = new DashboardAlert
            {
                SensorMacAddress = sensor.MacAddress,
                Type = "Connection",
                Severity = isOnline ? "Normal" : "Critical",
                Message = isOnline ? "Sensor connection restored." : "Sensor has disconnected."
            };

            if (isOnline)
            {
                ResolveActiveError(sensor.MacAddress, alert.Type);
                AlertStore.AddAlert(alert);
            }
            else
            {
                AddAlert(alert);
            }

            return true;
        }
    }

    public bool AddAlert(DashboardAlert alert)
    {
        if (alert is null)
        {
            throw new ArgumentNullException(nameof(alert));
        }

        if (string.IsNullOrWhiteSpace(alert.SensorMacAddress) ||
            string.IsNullOrWhiteSpace(alert.Type) ||
            string.IsNullOrWhiteSpace(alert.Severity))
        {
            throw new ArgumentException(
                "Sensor MAC address, alert type and severity are required.",
                nameof(alert));
        }

        lock (_lock)
        {
            // One active error per device and error type, regardless of severity

            var errorKey = CreateActiveErrorKey(
                alert.SensorMacAddress,
                alert.Type);

            if (!_activeErrors.TryAdd(errorKey, alert))
            {
                return false;
            }

            int priority = GetAlertPriority(alert.Severity);

            _priorityAlerts.Enqueue(alert, (priority, _alertArrival++));
            AlertStore.AddAlert(alert);

            return true;
        }
    }

    private static int GetAlertPriority(string severity) => severity.Trim().ToLowerInvariant() switch
    {
        "critical" => 0,
        "high" => 1,
        "medium" => 2,
        _ => 3
    };

    private static string CreateActiveErrorKey(
        string sensorMacAddress,
        string errorType)
    {
        return $"{sensorMacAddress.Trim()}::{errorType.Trim()}";
    }

    /// <summary>
    /// Marks a device error as resolved so the same error can be detected again.
    /// Dequeuing an alert does not resolve the underlying device error.
    /// </summary>
    public bool ResolveActiveError(
        string sensorMacAddress,
        string errorType)
    {
        if (string.IsNullOrWhiteSpace(sensorMacAddress) ||
            string.IsNullOrWhiteSpace(errorType))
        {
            return false;
        }

        lock (_lock)
        {
            var errorKey = CreateActiveErrorKey(
                sensorMacAddress,
                errorType);

            if (!_activeErrors.Remove(errorKey, out var alert))
                return false;

            _priorityAlerts.Remove(alert, out _, out _);
            AlertStore.MarkResolved(alert);

            return true;
        }
    }

    public List<DashboardAlert> GetActiveAlerts()
    {
        lock (_lock)
            return _activeErrors.Values.OrderByDescending(alert => alert.CreatedAt).ToList();
    }

    public DashboardAlert? ProcessNextPriorityAlert(string? expectedAlertId = null)
    {
        lock (_lock)
        {
            if (!_priorityAlerts.TryPeek(out var next, out _) ||
                (expectedAlertId is not null && next.Id != expectedAlertId))
                return null;

            return _priorityAlerts.Dequeue();
        }
    }

    public Sensor? FindDevice(string macAddress) =>
        SensorStore.TryGetSensor(macAddress.Trim(), out var sensor) ? sensor : null;

    public object GetStatus()
    {
        lock (_lock)
        {
            var sensors = SensorStore.GetSensors();

            return new
            {
                pendingPriorityAlerts = _priorityAlerts.Count,
                commandHistoryCount = _commandHistory.Count,
                registeredDevices = sensors.Count,
                activeErrors = _activeErrors.Count,
                devices = sensors,
                recentHistory = _historicalLogs
                    .SelectMany(entry => entry.Value)
                    .OrderByDescending(entry => entry.Timestamp)
                    .Take(50)
                    .ToList()
            };
        }
    }

    public (bool Success, string Message, DeviceCommand? Command)
        ExecuteCommand(CommandRequest request)
    {
        lock (_lock)
        {
            if (string.IsNullOrWhiteSpace(request.DeviceMacAddress))
            {
                return (false, "A device MAC address is required.", null);
            }

            if (string.IsNullOrWhiteSpace(request.Command))
            {
                return (false, "A command is required.", null);
            }

            if (!SensorStore.TryGetSensor(request.DeviceMacAddress.Trim(), out var sensor) ||
                sensor is null)
            {
                return (false, "Device not found. Register the sensor first.", null);
            }

            if (!sensor.IsOnline)
            {
                return (false, "The device is offline and cannot receive commands.", null);
            }

            if (sensor.Category != "Actuator")
                return (false, "Only actuators accept operating commands.", null);

            var requestedCommand = request.Command.Trim().ToLowerInvariant();

            var newState = requestedCommand switch
            {
                "on" or "turn on" or "start" => "On",
                "off" or "turn off" or "stop" => "Off",
                "open" => "Open",
                "close" => "Closed",
                _ => null
            };

            if ((sensor.ActuatorType == "Relay" && newState is not ("On" or "Off")) ||
                (sensor.ActuatorType == "Valve" && newState is not ("Open" or "Closed")))
                return (false, sensor.ActuatorType == "Relay"
                    ? "Relays only accept Turn On and Turn Off."
                    : "Valves only accept Open and Close.", null);

            if (newState is null)
            {
                return (
                    false,
                    "Unsupported command. Use on, off, start, stop, open or close.",
                    null);
            }

            // Require a route to the actuator.

            if (!network.FindRoute(sensor.MacAddress).IsReachable)
                return (false, "The device has no active mesh route from the gateway.", null);

            var previousState = GetDeviceState(sensor.MacAddress);

            var command = new DeviceCommand
            {
                DeviceMacAddress = sensor.MacAddress,
                DeviceName = GetDeviceName(sensor),
                Command = request.Command.Trim(),
                PreviousState = previousState,
                NewState = newState,
                CreatedAt = DateTime.UtcNow
            };

            _deviceStates[sensor.MacAddress] = newState;
            _commandHistory.Push(command);
            _allCommands.Add(command);

            return (true, "Command executed successfully.", command);
        }
    }

    public (bool Success, string Message, DeviceCommand? Command)
        UndoLastCommand()
    {
        lock (_lock)
        {
            if (_commandHistory.Count == 0)
            {
                return (false, "There are no commands available to undo.", null);
            }

            var command = _commandHistory.Pop();

            // Restore the state and keep the history entry.

            _deviceStates[command.DeviceMacAddress] = command.PreviousState;
            command.IsUndone = true;

            return (
                true,
                $"Command undone. Device state restored to {command.PreviousState}.",
                command);
        }
    }

    private static string GetDeviceName(Sensor sensor) =>
        string.IsNullOrWhiteSpace(sensor.Category)
            ? sensor.MacAddress
            : $"{sensor.Category} ({sensor.MacAddress})";

    public List<DeviceCommand> GetCommandHistory()
    {
        lock (_lock)
        {
            return _allCommands.AsEnumerable().Reverse()
                .ToList();
        }
    }

    internal void InitializeDemoDevice(string macAddress)
    {
        lock (_lock)
            _deviceStates.TryAdd(macAddress, "On");
    }

    public Dictionary<string, string> GetDeviceStates()
    {
        lock (_lock)
        {
            return SensorStore.GetSensors().ToDictionary(sensor => sensor.MacAddress,
                sensor => GetDeviceState(sensor.MacAddress));
        }
    }

    public string GetDeviceState(string macAddress)
    {
        lock (_lock)
        {
            return _deviceStates.TryGetValue(macAddress, out var state)
                ? state
                : SensorStore.TryGetSensor(macAddress, out var sensor) && sensor.ActuatorType == "Valve" ? "Closed" : "Off";
        }
    }

    public List<CommandStreamTelemetry> GetHistoricalTelemetry()
    {
        lock (_lock)
        {
            return _historicalLogs
                .SelectMany(entry => entry.Value)
                .OrderByDescending(packet => packet.Timestamp)
                .ToList();
        }
    }

    public List<DashboardAlert> GetQueuedPriorityAlerts()
    {
        lock (_lock)
        {
            // Show the most urgent alerts first.

            return _priorityAlerts.UnorderedItems
                .OrderBy(item => item.Priority)
                .Select(item => item.Element)
                .ToList();
        }
    }

    public SearchActivity RecordSearch(string query)
    {
        lock (_lock)
        {
            var search = new SearchActivity
            {
                Query = query.Trim(),
                CreatedAt = DateTime.UtcNow
            };

            _searchHistory.Add(search);

            return search;
        }
    }

    public List<SearchActivity> GetSearchHistory()
    {
        lock (_lock)
        {
            return _searchHistory
                .OrderByDescending(search => search.CreatedAt)
                .ToList();
        }
    }

    public List<SuggestedAction> GetSuggestedActions()
    {
        lock (_lock)
        {
            return _activeErrors.Values
                .OrderBy(alert => GetAlertPriority(alert.Severity))
                .ThenByDescending(alert => alert.CreatedAt)
                .Select(CreateSuggestedAction)
                .ToList();
        }
    }

    private SuggestedAction CreateSuggestedAction(DashboardAlert alert)
    {
        var (title, nextStep) = alert.Type.Trim().ToLowerInvariant() switch
        {
            "temperature" => ("Check high temperature", "Verify the reading and check the sensor location for a heat source or poor ventilation."),
            "power" => ("Investigate the power spike", "Compare recent power readings and check which equipment was running at the time."),
            "moisture" => ("Check low moisture levels", "Verify the moisture reading and check the irrigation supply or watering schedule."),
            "connection" => ("Restore the sensor connection", "Check the sensor status and its links in Network Topology before retrying a command."),
            _ => ("Investigate the device alert", "Review the alert and the sensor's recent readings before resolving it.")
        };

        if (alert.Type.Equals("Moisture", StringComparison.OrdinalIgnoreCase) &&
            _searchHistory.Any(search => search.CreatedAt >= alert.CreatedAt &&
                search.CreatedAt - alert.CreatedAt <= TimeSpan.FromMinutes(30) &&
                search.Query.Contains("pump", StringComparison.OrdinalIgnoreCase)))
        {
            title = "Check the irrigation pump";
            nextStep = "Verify the low reading, then check the pump and water supply you searched for.";
        }

        var relatedCommand = _allCommands.LastOrDefault(command =>
            !command.IsStatusChange && !command.IsUndone &&
            command.DeviceMacAddress.Equals(alert.SensorMacAddress, StringComparison.OrdinalIgnoreCase) &&
            command.CreatedAt <= alert.CreatedAt &&
            alert.CreatedAt - command.CreatedAt <= TimeSpan.FromHours(1));

        return new SuggestedAction
        {
            AlertId = alert.Id,
            Title = title,
            Reason = alert.Message,
            NextStep = nextStep,
            Context = relatedCommand is null ? null : $"Recent command before this alert: {relatedCommand.Command}.",
            Priority = alert.Severity,
            DeviceMacAddress = alert.SensorMacAddress,
            CreatedAt = alert.CreatedAt
        };
    }
}

//--------------------------------------End of file--------------------------------------//
