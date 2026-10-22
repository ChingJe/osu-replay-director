using System.Text.Json;
using osu.Game.Beatmaps;
using osu.Game.Rulesets.Mods;

namespace OrdHelper.Performance;

/// <summary>
/// The last difficulty computed with its cut beatmaps, kept for the next request about the same
/// file and mods. The player asks for <c>pp.difficulty</c> and then <c>pp.play</c> of the same
/// beatmap, and the difficulty after every object grows with the square of the number of
/// objects (tens of seconds for the longest beatmaps), so it is computed once for both.
/// </summary>
internal static class TimedAnalyses
{
    private static readonly Lock Gate = new();
    private static (string Key, FlatWorkingBeatmap Beatmap, Mod[] Mods, DifficultyAnalysis Analysis)? last;

    /// <summary>The beatmap, its mods and their difficulty with every cut, computed or kept.</summary>
    public static (FlatWorkingBeatmap Beatmap, Mod[] Mods, DifficultyAnalysis Analysis) Get(
        string path, JsonElement modsJson, string method, CancellationToken cancellation)
    {
        // The file's size and time stand for its contents: a changed file is read again.
        var key = Key(path, modsJson);
        lock (Gate)
        {
            if (key is not null && last is { } kept && kept.Key == key)
                return (kept.Beatmap, kept.Mods, kept.Analysis);
        }
        var beatmap = BeatmapInput.Load(path, method);
        var mods = BeatmapInput.Mods(modsJson, method);
        var analysis = DifficultyAnalysis.Run(beatmap, mods, withTimed: true, cancellation);
        lock (Gate)
        {
            last = key is null ? null : (key, beatmap, mods, analysis);
        }
        return (beatmap, mods, analysis);
    }

    private static string? Key(string path, JsonElement mods)
    {
        try
        {
            var file = new FileInfo(path);
            if (!file.Exists)
                return null;
            return string.Join('\n', file.FullName, file.Length, file.LastWriteTimeUtc.Ticks, mods.GetRawText());
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            return null;
        }
    }
}
