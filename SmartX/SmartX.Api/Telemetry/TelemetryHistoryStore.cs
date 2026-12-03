//--------------------------------------Start of file--------------------------------------//
// Summary: Tracks stored temperature batches.

namespace SmartX.Api.Telemetry;

public static class TelemetryHistoryStore
{
    private static readonly object Sync = new();
    private static readonly List<TelemetryPacket<float>[]> TemperatureBatches = new();

    public static void AddTemperatureBatch(TelemetryPacket<float>[] batch)
    {
        lock (Sync)
            TemperatureBatches.Add(batch);
    }

    // Copy the batch list under the lock.

    public static List<TelemetryPacket<float>[]> GetTemperatureBatches()
    {
        lock (Sync)
            return new List<TelemetryPacket<float>[]>(TemperatureBatches);
    }
}

//--------------------------------------End of file--------------------------------------//
