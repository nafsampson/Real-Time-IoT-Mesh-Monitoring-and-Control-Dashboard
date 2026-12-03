//--------------------------------------Start of file--------------------------------------//
// Summary: Exposes the system alert feed for the Smart X dashboard.

using SmartX.Api.Stores;

namespace SmartX.Api.Endpoints;

public static class DashboardEndpoints
{
    public static void MapDashboardEndpoints(
        this WebApplication app)
    {
        app.MapGet(
            "/api/dashboard/alerts",
            () =>
            {
                return Results.Ok(
                    AlertStore.GetAlerts());
            });

        // Clear the dashboard feed.

        app.MapDelete(
            "/api/dashboard/alerts",
            () =>
            {
                AlertStore.ClearAlerts();

                return Results.Ok(new
                {
                    message =
                        "Dashboard alerts cleared."
                });
            });
    }
}

//--------------------------------------End of file--------------------------------------//
