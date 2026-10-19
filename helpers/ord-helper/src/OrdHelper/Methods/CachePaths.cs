using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// Checks that a path a request names lies inside the configured cache folder. This is what
/// keeps the helper from ever writing anywhere else (in particular in the osu! folders).
/// </summary>
internal static class CachePaths
{
    // Windows and (by default) macOS file systems ignore case, so a different case may name the
    // same folder. Comparing without case there only ever rejects more paths.
    private static readonly StringComparison Comparison =
        OperatingSystem.IsWindows() || OperatingSystem.IsMacOS()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;

    public static string Resolve(HelperState state, string requested, string method, string field)
    {
        var cacheDir = state.CacheDir
            ?? throw HelperException.BadRequest($"{method}: call helper.configure first");
        if (!Path.IsPathFullyQualified(requested))
            throw HelperException.BadRequest($"{method}: {field} must be an absolute path");
        var full = Path.GetFullPath(requested);
        var prefix = cacheDir + Path.DirectorySeparatorChar;
        if (!full.StartsWith(prefix, Comparison))
            throw HelperException.BadRequest($"{method}: {field} must be inside the cache folder");
        if (File.Exists(full) && new FileInfo(full).LinkTarget is not null)
            throw HelperException.BadRequest($"{method}: {field} must not be a link");
        return full;
    }
}
