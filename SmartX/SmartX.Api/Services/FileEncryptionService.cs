//--------------------------------------Start of file--------------------------------------//
// Summary: Encrypts and decrypts stored sensor attachments.

using System.Security.Cryptography;
using System.Text;

namespace SmartX.Api.Services;

public sealed class FileEncryptionService
{
    private static ReadOnlySpan<byte> Format => "SMX1"u8;
    private const int NonceSize = 12;
    private const int TagSize = 16;
    private readonly byte[] _key;

    public FileEncryptionService(IConfiguration configuration)
    {
        var secret = configuration["FileEncryption:Key"];
        if (string.IsNullOrWhiteSpace(secret) || secret.Length < 32)
            throw new InvalidOperationException("Configure FileEncryption:Key with a random secret of at least 32 characters.");

        _key = SHA256.HashData(Encoding.UTF8.GetBytes(secret));
    }

    public byte[] Encrypt(byte[] plaintext, string attachmentId)
    {
        var encrypted = new byte[Format.Length + NonceSize + TagSize + plaintext.Length];
        Format.CopyTo(encrypted);
        var nonce = encrypted.AsSpan(Format.Length, NonceSize);
        var tag = encrypted.AsSpan(Format.Length + NonceSize, TagSize);
        var ciphertext = encrypted.AsSpan(Format.Length + NonceSize + TagSize);
        RandomNumberGenerator.Fill(nonce);

        using var aes = new AesGcm(_key, TagSize);
        // Bind the encrypted data to its attachment ID.

        aes.Encrypt(nonce, plaintext, ciphertext, tag, Encoding.UTF8.GetBytes(attachmentId));
        return encrypted;
    }

    public byte[] Decrypt(byte[] encrypted, string attachmentId)
    {
        var headerSize = Format.Length + NonceSize + TagSize;
        if (encrypted.Length < headerSize || !encrypted.AsSpan(0, Format.Length).SequenceEqual(Format))
            throw new CryptographicException("Unsupported attachment format.");

        var nonce = encrypted.AsSpan(Format.Length, NonceSize);
        var tag = encrypted.AsSpan(Format.Length + NonceSize, TagSize);
        var ciphertext = encrypted.AsSpan(headerSize);
        var plaintext = new byte[ciphertext.Length];

        using var aes = new AesGcm(_key, TagSize);
        aes.Decrypt(nonce, ciphertext, tag, plaintext, Encoding.UTF8.GetBytes(attachmentId));
        return plaintext;
    }
}

//--------------------------------------End of file--------------------------------------//
