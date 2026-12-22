using System.Reflection;
using System.Text.Json;
using Newtonsoft.Json;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.IO;
using osu.Game.Online.API;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu;
using osu.Game.Scoring;
using OrdHelper.Protocol;

namespace OrdHelper.Performance;

/// <summary>
/// Reads the inputs of the <c>pp.*</c> methods the way osu! computes star ratings and pp: a
/// <c>.osu</c> file with lazer's decoder set up as its difficulty calculation sets it up, and
/// mods as lazer's <c>APIMod</c> JSON.
/// </summary>
internal static class BeatmapInput
{
    /// <summary>The osu!standard ruleset; only its beatmaps are accepted.</summary>
    public static readonly OsuRuleset Ruleset = new();

    static BeatmapInput()
    {
        // The decoder looks rulesets up by the beatmap's mode. Registering them once here keeps
        // that lookup from being set up by several threads at the same time.
        Decoder.RegisterDependencies(new AssemblyRulesetStore());
    }

    /// <summary>
    /// The version of osu!'s packages that compute star ratings and pp (for example 2026.1124.0):
    /// a different version may compute different values.
    /// </summary>
    public static string CalculatorVersion { get; } = PackageVersion(typeof(OsuRuleset).Assembly);

    /// <summary>
    /// Reads a <c>.osu</c> file. NOT_FOUND when there is no such file; INVALID_BEATMAP when it
    /// cannot be parsed, is not an osu!standard beatmap or has no hit objects.
    /// <para>
    /// Files of formats before v5 are read without the 24 ms osu! adds to their times for
    /// gameplay, as osu!'s difficulty calculation reads them (osu-tools and the website use
    /// <c>LegacyDifficultyCalculatorBeatmapDecoder</c>, which turns <c>ApplyOffsets</c> off):
    /// the star ratings and pp then match the official ones. The times the methods report are
    /// moved back onto the gameplay timeline (see <see cref="GameplayOffset"/>).
    /// </para>
    /// </summary>
    public static FlatWorkingBeatmap Load(string path, string method)
    {
        if (!System.IO.Path.IsPathFullyQualified(path))
            throw HelperException.BadRequest($"{method}: path must be an absolute path");
        Beatmap beatmap;
        try
        {
            var bytes = File.ReadAllBytes(path);
            if (DeclaredMode(bytes) is { } mode && mode != Ruleset.RulesetInfo.OnlineID)
                throw new HelperException(HelperErrorCode.InvalidBeatmap, $"{method}: not an osu!standard beatmap");
            using var stream = new MemoryStream(bytes, writable: false);
            using var reader = new LineBufferedReader(stream);
            var decoder = Decoder.GetDecoder<Beatmap>(reader);
            if (decoder is LegacyBeatmapDecoder legacy)
                legacy.ApplyOffsets = false;
            beatmap = decoder.Decode(reader);
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException)
        {
            throw new HelperException(HelperErrorCode.NotFound, $"{method}: the beatmap file does not exist");
        }
        catch (Exception error) when (error is not (HelperException or OperationCanceledException or UnauthorizedAccessException or OutOfMemoryException))
        {
            throw new HelperException(HelperErrorCode.InvalidBeatmap, $"{method}: the beatmap cannot be read ({error.Message})");
        }
        if (beatmap.HitObjects.Count == 0)
            throw new HelperException(HelperErrorCode.InvalidBeatmap, $"{method}: the beatmap has no hit objects");
        beatmap.BeatmapInfo.Ruleset = Ruleset.RulesetInfo;
        return new FlatWorkingBeatmap(beatmap);
    }

    /// <summary>
    /// The milliseconds osu! adds to every time of a beatmap of this format for gameplay, which
    /// <see cref="Load"/> leaves out: 24 before format v5, else 0.
    /// </summary>
    public static double GameplayOffset(int formatVersion) =>
        formatVersion < 5 ? LegacyBeatmapDecoder.EARLY_VERSION_TIMING_OFFSET : 0;

    /// <summary>
    /// Reads mods given as a JSON array of lazer's <c>APIMod</c>s (settings under lazer's names,
    /// such as <c>speed_change</c>). An unknown acronym or a malformed entry is a BAD_REQUEST.
    /// </summary>
    public static Mod[] Mods(JsonElement mods, string method)
    {
        if (mods.ValueKind != JsonValueKind.Array)
            throw HelperException.BadRequest($"{method}: mods must be an array");
        List<APIMod>? parsed;
        try
        {
            // lazer reads the mods of its replays with Newtonsoft.Json; the same reader is used
            // here so that settings are converted exactly as lazer converts them.
            parsed = JsonConvert.DeserializeObject<List<APIMod>>(mods.GetRawText());
        }
        catch (Newtonsoft.Json.JsonException error)
        {
            throw HelperException.BadRequest($"{method}: invalid mods ({error.Message})");
        }
        var result = new List<Mod>();
        foreach (var apiMod in parsed ?? [])
        {
            if (apiMod is null || string.IsNullOrEmpty(apiMod.Acronym))
                throw HelperException.BadRequest($"{method}: every mod needs an acronym");
            var mod = apiMod.ToMod(Ruleset);
            if (mod is UnknownMod)
                throw HelperException.BadRequest($"{method}: unknown mod {apiMod.Acronym}");
            result.Add(mod);
        }
        return [.. result];
    }

    /// <summary>
    /// The <c>Mode</c> of the file's <c>[General]</c> section, or null when it has none (osu!).
    /// lazer's decoder skips a line it cannot apply, so a beatmap of a ruleset the helper does
    /// not include would otherwise be read as an osu!standard one.
    /// </summary>
    private static int? DeclaredMode(byte[] bytes)
    {
        using var reader = new StreamReader(new MemoryStream(bytes, writable: false));
        var inGeneral = false;
        while (reader.ReadLine() is { } line)
        {
            var text = line.Trim();
            if (text.StartsWith('['))
            {
                if (inGeneral)
                    return null;
                inGeneral = text.Equals("[General]", StringComparison.Ordinal);
                continue;
            }
            if (!inGeneral)
                continue;
            var colon = text.IndexOf(':');
            if (colon > 0 && text[..colon].Trim() == "Mode")
                return int.TryParse(text[(colon + 1)..].Trim(), System.Globalization.CultureInfo.InvariantCulture, out var mode) ? mode : null;
        }
        return null;
    }

    private static string PackageVersion(Assembly assembly)
    {
        var version =
            assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? assembly.GetName().Version?.ToString()
            ?? "unknown";
        var plus = version.IndexOf('+');
        return plus < 0 ? version : version[..plus];
    }
}
