//--------------------------------------Start of file--------------------------------------//
// Summary: Indexes timestamped readings and supports historical range and latest-reading queries.

using System.Globalization;
using SmartX.Api.Models;
using SmartX.Api.Telemetry;

namespace SmartX.Api.Services;

/// <summary>
/// AVL tree index for historical telemetry. Each node represents one UTC timestamp;
/// readings sharing that timestamp are kept together in the node.
/// </summary>
public sealed class TelemetryAvlTree
{
    private sealed class Node
    {
        public long Key { get; }
        public List<HistoricalTelemetryReading> Readings { get; } = new();
        public Node? Left { get; set; }
        public Node? Right { get; set; }
        public int Height { get; set; } = 1;

        public Node(long key, HistoricalTelemetryReading reading)
        {
            Key = key;
            Readings.Add(reading);
        }
    }

    private readonly object _sync = new();
    private readonly Dictionary<(string Sensor, string Metric), HistoricalTelemetryReading> _latest = new();
    private Node? _root;
    private int _readingCount;
    private int _timestampCount;

    public int Count
    {
        get { lock (_sync) return _readingCount; }
    }

    public int DistinctTimestampCount
    {
        get { lock (_sync) return _timestampCount; }
    }

    public int TreeHeight
    {
        get { lock (_sync) return HeightOf(_root); }
    }

    public void Add<T>(TelemetryPacket<T> packet)
    {
        ArgumentNullException.ThrowIfNull(packet);

        var reading = new HistoricalTelemetryReading
        {
            SensorMacAddress = packet.SensorMacAddress,
            MetricName = packet.MetricName,
            Value = Convert.ToString(packet.Value, CultureInfo.InvariantCulture) ?? string.Empty,
            Unit = packet.Unit,
            Timestamp = packet.Timestamp.Kind == DateTimeKind.Utc
                ? packet.Timestamp
                : packet.Timestamp.ToUniversalTime()
        };

        Add(reading);
    }

    public void Add(HistoricalTelemetryReading reading)
    {
        ArgumentNullException.ThrowIfNull(reading);
        if (string.IsNullOrWhiteSpace(reading.SensorMacAddress))
            throw new ArgumentException("Sensor MAC address is required.", nameof(reading));
        if (string.IsNullOrWhiteSpace(reading.MetricName))
            throw new ArgumentException("Metric name is required.", nameof(reading));

        var normalized = new HistoricalTelemetryReading
        {
            SensorMacAddress = reading.SensorMacAddress.Trim(),
            MetricName = reading.MetricName.Trim(),
            Value = reading.Value,
            Unit = reading.Unit,
            Timestamp = reading.Timestamp.Kind == DateTimeKind.Utc
                ? reading.Timestamp
                : reading.Timestamp.ToUniversalTime()
        };

        lock (_sync)
        {
            var key = normalized.Timestamp.Ticks;
            var existed = ContainsKey(_root, key);
            _root = Insert(_root, key, normalized);
            var identity = (normalized.SensorMacAddress.ToUpperInvariant(), normalized.MetricName.ToUpperInvariant());
            // Keep the newest reading in the live view.

            if (!_latest.TryGetValue(identity, out var previous) || previous.Timestamp <= normalized.Timestamp)
                _latest[identity] = normalized;
            _readingCount++;
            if (!existed) _timestampCount++;
        }
    }

    public List<HistoricalTelemetryReading> GetLatest()
    {
        lock (_sync)
            return _latest.Values.ToList();
    }

    /// <summary>Returns readings in the inclusive UTC range, ordered oldest to newest.</summary>
    public List<HistoricalTelemetryReading> GetRange(DateTime start, DateTime end, int limit, string? sensorMacAddress = null, int offset = 0)
    {
        var startUtc = start.Kind == DateTimeKind.Utc ? start : start.ToUniversalTime();
        var endUtc = end.Kind == DateTimeKind.Utc ? end : end.ToUniversalTime();
        if (startUtc > endUtc)
            throw new ArgumentException("The start time must be earlier than or equal to the end time.");

        lock (_sync)
        {
            var results = new List<HistoricalTelemetryReading>();
            CollectRange(_root, startUtc.Ticks, endUtc.Ticks, limit, results, sensorMacAddress, ref offset);
            results.Reverse();
            return results;
        }
    }

    public void Clear()
    {
        lock (_sync)
        {
            _root = null;
            _latest.Clear();
            _readingCount = 0;
            _timestampCount = 0;
        }
    }

    private static Node Insert(Node? node, long key, HistoricalTelemetryReading reading)
    {
        if (node is null) return new Node(key, reading);

        if (key < node.Key)
            node.Left = Insert(node.Left, key, reading);
        else if (key > node.Key)
            node.Right = Insert(node.Right, key, reading);
        else
        {
            node.Readings.Add(reading);
            return node;
        }

        UpdateHeight(node);
        var balance = BalanceOf(node);

        // Left-left

        if (balance > 1 && key < node.Left!.Key)
            return RotateRight(node);
        // Right-right

        if (balance < -1 && key > node.Right!.Key)
            return RotateLeft(node);
        // Left-right

        if (balance > 1 && key > node.Left!.Key)
        {
            node.Left = RotateLeft(node.Left!);
            return RotateRight(node);
        }
        // Right-left

        if (balance < -1 && key < node.Right!.Key)
        {
            node.Right = RotateRight(node.Right!);
            return RotateLeft(node);
        }

        return node;
    }

    private static void CollectRange(Node? node, long start, long end, int limit,
        List<HistoricalTelemetryReading> results, string? sensorMacAddress, ref int offset)
    {
        if (node is null || results.Count == limit) return;
        if (node.Key < end) CollectRange(node.Right, start, end, limit, results, sensorMacAddress, ref offset);
        if (node.Key >= start && node.Key <= end)
        {
            for (var index = node.Readings.Count - 1; index >= 0 && results.Count < limit; index--)
            {
                var reading = node.Readings[index];
                if (sensorMacAddress is not null && !string.Equals(reading.SensorMacAddress, sensorMacAddress, StringComparison.OrdinalIgnoreCase))
                    continue;

                // Skip matching readings from earlier pages.

                if (offset > 0) offset--;
                else results.Add(reading);
            }
        }
        if (node.Key > start) CollectRange(node.Left, start, end, limit, results, sensorMacAddress, ref offset);
    }

    private static bool ContainsKey(Node? node, long key)
    {
        while (node is not null)
        {
            if (key == node.Key) return true;
            node = key < node.Key ? node.Left : node.Right;
        }
        return false;
    }

    private static int HeightOf(Node? node) => node?.Height ?? 0;
    private static int BalanceOf(Node node) => HeightOf(node.Left) - HeightOf(node.Right);

    private static void UpdateHeight(Node node) =>
        node.Height = 1 + Math.Max(HeightOf(node.Left), HeightOf(node.Right));

    private static Node RotateRight(Node pivot)
    {
        var newRoot = pivot.Left!;
        var movedSubtree = newRoot.Right;
        newRoot.Right = pivot;
        pivot.Left = movedSubtree;
        UpdateHeight(pivot);
        UpdateHeight(newRoot);
        return newRoot;
    }

    private static Node RotateLeft(Node pivot)
    {
        var newRoot = pivot.Right!;
        var movedSubtree = newRoot.Left;
        newRoot.Left = pivot;
        pivot.Right = movedSubtree;
        UpdateHeight(pivot);
        UpdateHeight(newRoot);
        return newRoot;
    }
}

//--------------------------------------End of file--------------------------------------//
