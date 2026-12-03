//--------------------------------------Start of file--------------------------------------//

using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using SmartX.Api.Endpoints;
using SmartX.Api.Services;
using SmartX.Api.Stores;

var builder = WebApplication.CreateBuilder(args);
// Operator key

var operatorKey = builder.Configuration["Access:OperatorKey"];
if (string.IsNullOrWhiteSpace(operatorKey) || operatorKey.Length < 32)
    throw new InvalidOperationException("Configure Access:OperatorKey with a random secret of at least 32 characters.");

var operatorKeyHash = SHA256.HashData(Encoding.UTF8.GetBytes(operatorKey));
builder.Services.AddControllers();

// API services

builder.Services.AddSingleton<FileEncryptionService>();
builder.Services.AddSingleton<MediaStore>();
builder.Services.AddSingleton<CommandStreamService>();
builder.Services.AddSingleton<TelemetryAvlTree>();
builder.Services.AddSingleton<MeshNetworkService>();
builder.Services.AddOpenApi();

// Session key storage

if (builder.Configuration["Access:SessionKeyDirectory"] is { Length: > 0 } sessionKeyDirectory)
{
    var path = Path.GetFullPath(sessionKeyDirectory, builder.Environment.ContentRootPath);
    builder.Services.AddDataProtection().SetApplicationName("SmartX")
        .PersistKeysToFileSystem(Directory.CreateDirectory(path));
}

// Cookie authentication

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "SmartX.Session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = false;
        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = context =>
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };

        // End sessions after an operator key change.

        options.Events.OnValidatePrincipal = context =>
        {
            if (context.Principal?.FindFirstValue("key-version") != Convert.ToHexString(operatorKeyHash))
                context.RejectPrincipal();
            return Task.CompletedTask;
        };
    });

// Operator access and sign-in limits

builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser().RequireRole("Operator").Build());
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddFixedWindowLimiter("sign-in", limiter =>
    {
        limiter.PermitLimit = 10;
        limiter.Window = TimeSpan.FromMinutes(1);
    });
});

var app = builder.Build();
// Check media storage and encryption settings.

_ = app.Services.GetRequiredService<MediaStore>();
_ = app.Services.GetRequiredService<FileEncryptionService>();
if (app.Environment.IsDevelopment())
    app.MapOpenApi();

// Request pipeline

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.Use(async (context, next) =>
{
    // Require the Smart X header for API writes.

    var request = context.Request;
    if (request.Path.StartsWithSegments("/api"))
        context.Response.Headers.CacheControl = "no-store";
    if (request.Path.StartsWithSegments("/api") &&
        !HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method) &&
        request.Headers["X-SmartX-Request"] != "1")
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    await next(context);
});

// Session routes

app.MapPost("/api/session", async (SignInRequest request, HttpContext context) =>
{
    var suppliedHash = SHA256.HashData(Encoding.UTF8.GetBytes(request.Key ?? ""));
    // Compare key hashes in fixed time.

    if (!CryptographicOperations.FixedTimeEquals(suppliedHash, operatorKeyHash))
        return Results.Unauthorized();

    var identity = new ClaimsIdentity(
        [new(ClaimTypes.Name, "Smart X operator"), new(ClaimTypes.Role, "Operator"),
         new("key-version", Convert.ToHexString(operatorKeyHash))],
        CookieAuthenticationDefaults.AuthenticationScheme);
    await context.SignInAsync(new ClaimsPrincipal(identity));
    return Results.NoContent();
}).AllowAnonymous().RequireRateLimiting("sign-in");
app.MapGet("/api/session", () => Results.NoContent());
app.MapDelete("/api/session", async (HttpContext context) =>
{
    await context.SignOutAsync();
    return Results.NoContent();
});

// API routes

app.MapControllers();
app.MapSensorEndpoints();
app.MapTelemetryEndpoints();
app.MapMediaEndpoints();
app.MapDashboardEndpoints();
app.MapCommandStreamEndpoints();
app.MapMeshNetworkEndpoints();
app.Run();

record SignInRequest(string? Key);

//--------------------------------------End of file--------------------------------------//
