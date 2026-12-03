//--------------------------------------Start of file--------------------------------------//
// Summary: Keeps telemetry packets in the in-memory store.

namespace SmartX.Api.Stores;

public static class TelemetryStore
{
    private static readonly object Sync = new();
    private static readonly List<object> TelemetryHistory = new();

    public static void Add(object packet)
    {
        lock (Sync)
            TelemetryHistory.Add(packet);
    }

    // Copy readings under the lock.

    public static List<object> GetAll()
    {
        lock (Sync)
            return new List<object>(TelemetryHistory);
    }

    public static void Clear()
    {
        lock (Sync)
            TelemetryHistory.Clear();
    }
}

//--------------------------------------End of file--------------------------------------//
