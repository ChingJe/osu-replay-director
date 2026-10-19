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

    /// <summary>
    /// The cache folder as configured (absolute, normalised) and as its real path, with links in
    /// the folder's own path followed (for example macOS's /var, a link to /private/var). A
    /// request may name a path under either form.
    /// </summary>
    public static (string Configured, string Real) Configure(string cacheDir)
    {
        var configured = Path.TrimEndingDirectorySeparator(Path.GetFullPath(cacheDir));
        return (configured, Path.TrimEndingDirectorySeparator(RealPath(configured)));
    }

    /// <summary>
    /// The full path of <paramref name="requested"/>, which must be absolute and inside the cache
    /// folder; no part of it below the cache folder may be a link or junction (which could lead
    /// out of the folder).
    /// </summary>
    public static string Resolve(HelperState state, string requested, string method, string field)
    {
        var cacheDir = state.CacheDir
            ?? throw HelperException.BadRequest($"{method}: call helper.configure first");
        if (!Path.IsPathFullyQualified(requested))
            throw HelperException.BadRequest($"{method}: {field} must be an absolute path");
        var full = Path.GetFullPath(requested);
        var relative = RelativeTo(full, cacheDir) ?? RelativeTo(full, state.CacheDirReal ?? cacheDir)
            ?? throw HelperException.BadRequest($"{method}: {field} must be inside the cache folder");

        var current = cacheDir;
        foreach (var part in relative.Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries))
        {
            current = Path.Combine(current, part);
            FileSystemInfo info = Directory.Exists(current) ? new DirectoryInfo(current) : new FileInfo(current);
            if (info.Exists && info.LinkTarget is not null)
                throw HelperException.BadRequest($"{method}: {field} must not lead through a link");
        }
        return current;
    }

    /// <summary>The part of <paramref name="full"/> below <paramref name="folder"/>, or null.</summary>
    private static string? RelativeTo(string full, string folder)
    {
        var prefix = folder + Path.DirectorySeparatorChar;
        return full.StartsWith(prefix, Comparison) && full.Length > prefix.Length ? full[prefix.Length..] : null;
    }

    /// <summary>The path with every link among its existing components followed.</summary>
    private static string RealPath(string path)
    {
        var root = Path.GetPathRoot(path)!;
        var current = root;
        foreach (var part in path[root.Length..].Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries))
        {
            current = Path.Combine(current, part);
            var info = new DirectoryInfo(current);
            if (info.Exists && info.LinkTarget is not null)
                current = info.ResolveLinkTarget(returnFinalTarget: true)?.FullName ?? current;
        }
        return current;
    }
}
