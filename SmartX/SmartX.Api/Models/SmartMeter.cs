//--------------------------------------Start of file--------------------------------------//
// Summary: Defines the smart meter model and operations for combining readings.

namespace SmartX.Api.Models;

public class SmartMeter
{
    public string SensorMacAddress { get; set; } = string.Empty;

    public int PowerWatts { get; set; }

    // Combine the two power readings.

    public static SmartMeter operator +(SmartMeter left, SmartMeter right)
    {
        return new SmartMeter
        {
            SensorMacAddress = $"{left.SensorMacAddress} + {right.SensorMacAddress}",
            PowerWatts = left.PowerWatts + right.PowerWatts
        };
    }
}

public class AggregateMetersRequest
{
    public SmartMeter Meter1 { get; set; } = new();
    public SmartMeter Meter2 { get; set; } = new();
}

//--------------------------------------End of file--------------------------------------//
