//--------------------------------------Start of file--------------------------------------//
// Summary: Specifies how many test readings to generate.

namespace SmartX.Api.Models;

public class SeedTelemetryRequest
{
    // Default batch size

    public int Count { get; set; } = 1000;
}

//--------------------------------------End of file--------------------------------------//
