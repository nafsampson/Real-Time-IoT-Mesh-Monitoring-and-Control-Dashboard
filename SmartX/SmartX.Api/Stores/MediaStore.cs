//--------------------------------------Start of file--------------------------------------//
// Summary: Manages sensor attachment metadata and file storage.

using System.Collections.Concurrent;
using System.Text.Json;
using SmartX.Api.Models;

namespace SmartX.Api.Stores;

public sealed class MediaStore
{
    private readonly ConcurrentDictionary<string, MediaAttachment> _attachments = new();

    public MediaStore(IWebHostEnvironment environment, IConfiguration configuration)
    {
        DirectoryPath = Path.GetFullPath(configuration["Media:Directory"] ?? "Uploads", environment.ContentRootPath);
        Directory.CreateDirectory(DirectoryPath);

        foreach (var metadata in Directory.EnumerateFiles(DirectoryPath, "*.attachment.json"))
        {
            var attachment = JsonSerializer.Deserialize<MediaAttachment>(File.ReadAllText(metadata))
                ?? throw new InvalidDataException($"Missing attachment metadata in {metadata}.");
            if (!Guid.TryParseExact(attachment.Id, "D", out _) ||
                Path.GetFileName(attachment.StoredFileName) != attachment.StoredFileName ||
                !attachment.StoredFileName.StartsWith(attachment.Id + ".", StringComparison.Ordinal) ||
                !attachment.StoredFileName.EndsWith(".smx1", StringComparison.Ordinal) ||
                Path.GetFileName(metadata) != attachment.Id + ".attachment.json" ||
                !_attachments.TryAdd(attachment.Id, attachment))
                throw new InvalidDataException($"Invalid attachment metadata in {metadata}.");
        }

        var committedFiles = _attachments.Values.Select(attachment => attachment.StoredFileName)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var path in Directory.EnumerateFiles(DirectoryPath))
        {
            var name = Path.GetFileName(path);
            var separator = name.IndexOf('.');
            if (separator < 0 || !Guid.TryParseExact(name[..separator], "D", out _))
                continue;

            if (name.EndsWith(".smx1.tmp", StringComparison.Ordinal) ||
                name.EndsWith(".attachment.json.tmp", StringComparison.Ordinal) ||
                (name.EndsWith(".smx1", StringComparison.Ordinal) && !committedFiles.Contains(name)))
                File.Delete(path);
        }
    }

    public string DirectoryPath { get; }

    public string[] GetSensorAddresses() =>
        _attachments.Values.Select(attachment => attachment.SensorMacAddress)
            .Distinct(StringComparer.OrdinalIgnoreCase).Order(StringComparer.OrdinalIgnoreCase).ToArray();

    public async Task AddAttachmentAsync(MediaAttachment attachment, CancellationToken cancellationToken)
    {
        var path = Path.Combine(DirectoryPath, $"{attachment.Id}.attachment.json");
        var temporary = path + ".tmp";
        try
        {
            await File.WriteAllTextAsync(temporary, JsonSerializer.Serialize(attachment), cancellationToken);
            // Move the completed metadata into place.

            File.Move(temporary, path);
            _attachments[attachment.Id] = attachment;
        }
        finally
        {
            if (File.Exists(temporary))
                File.Delete(temporary);
        }
    }

    public List<MediaAttachment> GetAttachmentsForSensor(string macAddress) =>
        _attachments.Values.Where(attachment =>
            string.Equals(attachment.SensorMacAddress, macAddress, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(attachment => attachment.UploadedAt).ToList();

    public MediaAttachment? GetAttachment(string id) => _attachments.GetValueOrDefault(id);
}

//--------------------------------------End of file--------------------------------------//
