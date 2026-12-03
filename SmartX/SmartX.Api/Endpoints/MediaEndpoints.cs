//--------------------------------------Start of file--------------------------------------//
// Summary: Handles sensor attachment upload, listing, and download requests.

using System.Security.Cryptography;
using Microsoft.AspNetCore.Mvc;
using SmartX.Api.Models;
using SmartX.Api.Services;
using SmartX.Api.Stores;

namespace SmartX.Api.Endpoints;

public static class MediaEndpoints
{
    private const int MaxFileSize = 10 * 1024 * 1024;
    private static readonly Dictionary<string, string> AllowedTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".jpg"] = "image/jpeg", [".jpeg"] = "image/jpeg", [".png"] = "image/png",
        [".json"] = "application/json", [".txt"] = "text/plain",
        [".xml"] = "application/xml", [".log"] = "text/plain"
    };

    public static void MapMediaEndpoints(this WebApplication app)
    {
        app.MapPost("/api/media/upload", async (
            IFormFile file, [FromForm] string sensorMacAddress, FileEncryptionService encryption,
            MediaStore media, CancellationToken cancellationToken) =>
        {
            if (file.Length == 0 || file.Length > MaxFileSize)
                return Results.BadRequest(new { message = "Upload a file between 1 byte and 10 MB." });

            if (string.IsNullOrWhiteSpace(sensorMacAddress) ||
                !SensorStore.TryGetSensor(sensorMacAddress, out var sensor))
                return Results.BadRequest(new { message = "Sensor is not registered." });

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!AllowedTypes.TryGetValue(extension, out var contentType))
                return Results.BadRequest(new { message = "File type is not supported." });

            var attachment = new MediaAttachment
            {
                SensorMacAddress = sensor!.MacAddress,
                OriginalFileName = Path.GetFileName(file.FileName),
                ContentType = contentType,
                FileSize = file.Length
            };
            attachment.StoredFileName = $"{attachment.Id}{extension}.smx1";

            using var input = new MemoryStream((int)file.Length);
            await file.CopyToAsync(input, cancellationToken);
            var ciphertext = encryption.Encrypt(input.ToArray(), attachment.Id);
            var path = Path.Combine(media.DirectoryPath, attachment.StoredFileName);
            var temporary = path + ".tmp";
            var committed = false;
            try
            {
                await File.WriteAllBytesAsync(temporary, ciphertext, cancellationToken);
                // Move the completed encrypted file into place.

                File.Move(temporary, path);
                await media.AddAttachmentAsync(attachment, cancellationToken);
                committed = true;
            }
            finally
            {
                if (File.Exists(temporary))
                    File.Delete(temporary);
                if (!committed && File.Exists(path))
                    File.Delete(path);
            }

            return Results.Ok(new { message = "File uploaded successfully.", attachment });
        }).DisableAntiforgery();

        app.MapGet("/api/media/catalog/sensors", (MediaStore media) => Results.Ok(media.GetSensorAddresses()));

        app.MapGet("/api/media/{sensorMacAddress}", (string sensorMacAddress, MediaStore media) =>
        {
            var attachments = media.GetAttachmentsForSensor(sensorMacAddress);
            return attachments.Count == 0 && !SensorStore.TryGetSensor(sensorMacAddress, out _)
                ? Results.NotFound(new { message = "Sensor is not registered." })
                : Results.Ok(attachments);
        });

        app.MapGet("/api/media/download/{id}", async (
            string id, FileEncryptionService encryption, MediaStore media, CancellationToken cancellationToken) =>
        {
            var attachment = media.GetAttachment(id);
            if (attachment is null)
                return Results.NotFound(new { message = "Attachment was not found." });

            var path = Path.Combine(media.DirectoryPath, attachment.StoredFileName);
            var file = new FileInfo(path);
            if (!file.Exists)
                return Results.NotFound(new { message = "Stored file was not found." });
            if (file.Length > MaxFileSize + 32)
                return Results.Problem("The stored attachment is invalid.");

            try
            {
                var ciphertext = await File.ReadAllBytesAsync(path, cancellationToken);
                var plaintext = encryption.Decrypt(ciphertext, attachment.Id);
                return Results.File(plaintext, attachment.ContentType, attachment.OriginalFileName);
            }
            catch (CryptographicException)
            {
                return Results.Problem("The stored attachment failed its integrity check.");
            }
        });
    }
}

//--------------------------------------End of file--------------------------------------//
