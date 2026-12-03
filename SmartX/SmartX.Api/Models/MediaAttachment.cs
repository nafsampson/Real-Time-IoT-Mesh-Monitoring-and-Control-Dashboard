//--------------------------------------Start of file--------------------------------------//
// Summary: Stores metadata for a file attached to a sensor.

namespace SmartX.Api.Models;

public class MediaAttachment
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string SensorMacAddress { get; set; } = string.Empty;
    public string OriginalFileName { get; set; } = string.Empty;
    // Filename used on disk

    public string StoredFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public long FileSize { get; set; }
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
}

//--------------------------------------End of file--------------------------------------//
