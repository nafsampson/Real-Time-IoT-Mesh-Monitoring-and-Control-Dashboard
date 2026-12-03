//--------------------------------------Start of file--------------------------------------//
// Summary: Keeps the dashboard alert feed and records incident resolution.

using SmartX.Api.Models;

namespace SmartX.Api.Stores;

public static class AlertStore
{
    private static readonly object Sync = new();
    private static readonly List<DashboardAlert> Alerts = new();

    public static void AddAlert(DashboardAlert alert)
    {
        lock (Sync)
            Alerts.Add(alert);
    }

    public static List<DashboardAlert> GetAlerts()
    {
        lock (Sync)
            // Return the 20 newest alerts.

            return Alerts.OrderByDescending(alert => alert.CreatedAt).Take(20).ToList();
    }

    public static void MarkResolved(DashboardAlert alert)
    {
        lock (Sync)
        {
            var index = Alerts.FindIndex(entry => ReferenceEquals(entry, alert));
            if (index >= 0)
                Alerts[index] = alert with { ResolvedAt = DateTime.UtcNow };
        }
    }

    public static void ClearAlerts()
    {
        lock (Sync)
            Alerts.Clear();
    }
}

//--------------------------------------End of file--------------------------------------//
