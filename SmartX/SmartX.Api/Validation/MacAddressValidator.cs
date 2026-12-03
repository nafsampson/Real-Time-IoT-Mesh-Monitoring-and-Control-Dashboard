//--------------------------------------Start of file--------------------------------------//
// Summary: Validates MAC addresses and converts them to Smart X's standard format.

using System.Text.RegularExpressions;

namespace SmartX.Api.Validation;

internal static class MacAddressValidator
{
    private static readonly Regex Format = new(
        @"\A(?:[0-9a-f]{12}|[0-9a-f]{2}([:-])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2})\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static bool TryNormalize(string value, out string normalized)
    {
        var address = value.Trim();
        normalized = string.Empty;
        // Validate before normalizing.

        if (!Format.IsMatch(address))
            return false;

        var hex = address.Replace(":", "").Replace("-", "").ToUpperInvariant();
        normalized = string.Join(':', Enumerable.Range(0, 6).Select(index => hex.Substring(index * 2, 2)));
        return true;
    }
}

//--------------------------------------End of file--------------------------------------//
