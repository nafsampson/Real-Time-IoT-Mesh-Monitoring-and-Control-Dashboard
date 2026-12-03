//--------------------------------------Start of file--------------------------------------//
// Summary: Records operator search activity.


namespace SmartX.Api.Models;

public class SearchActivity
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string Query { get; set; } = string.Empty;
    // Store search time in UTC.

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

//--------------------------------------End of file--------------------------------------//
