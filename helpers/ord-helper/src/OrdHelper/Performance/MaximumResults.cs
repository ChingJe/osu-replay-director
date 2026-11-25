using osu.Game.Beatmaps;
using osu.Game.Rulesets.Objects;
using osu.Game.Rulesets.Scoring;

namespace OrdHelper.Performance;

/// <summary>
/// The judgements a play that hits everything gets from the first n hit objects of a playable
/// beatmap, for every n: osu!lazer's <c>ScoreInfo.MaximumStatistics</c> of a play of the beatmap
/// cut after n objects. lazer finds them by simulating autoplay (<c>JudgementProcessor
/// .SimulateAutoplay</c>), which gives every hit object and every nested object (slider heads,
/// ticks, repeats and tails) its judgement's maximum result; counting the same results per
/// object gives them for every n at once.
/// </summary>
/// <remarks>
/// Follows osu!lazer's <c>ScoreInfo.MaximumStatistics</c>, <c>JudgementProcessor.SimulateAutoplay</c>
/// and <c>Judgement.MaxResult</c> (Copyright (c) ppy Pty Ltd &lt;contact@ppy.sh&gt;, MIT Licence).
/// </remarks>
internal sealed class MaximumResults
{
    private readonly HitResult[] results;
    /// <summary>counts[n][k]: how many of results[k] the first n objects give.</summary>
    private readonly int[][] counts;

    public MaximumResults(IBeatmap playable)
    {
        var perObject = playable.HitObjects.Select(Count).ToList();
        results = [.. perObject.SelectMany(c => c.Keys).Distinct().Order()];
        counts = new int[perObject.Count + 1][];
        counts[0] = new int[results.Length];
        for (var n = 0; n < perObject.Count; n++)
        {
            counts[n + 1] = (int[])counts[n].Clone();
            for (var k = 0; k < results.Length; k++)
                counts[n + 1][k] += perObject[n].GetValueOrDefault(results[k]);
        }
    }

    /// <summary>The number of hit objects.</summary>
    public int ObjectCount => counts.Length - 1;

    /// <summary>The maximum statistics of the first <paramref name="objects"/> hit objects.</summary>
    public Dictionary<HitResult, int> Upto(int objects)
    {
        var statistics = new Dictionary<HitResult, int>();
        for (var k = 0; k < results.Length; k++)
        {
            if (counts[objects][k] > 0)
                statistics[results[k]] = counts[objects][k];
        }
        return statistics;
    }

    private static Dictionary<HitResult, int> Count(HitObject hitObject)
    {
        var statistics = new Dictionary<HitResult, int>();
        Add(hitObject, statistics);
        return statistics;
    }

    private static void Add(HitObject hitObject, Dictionary<HitResult, int> statistics)
    {
        foreach (var nested in hitObject.NestedHitObjects)
            Add(nested, statistics);
        var result = hitObject.Judgement.MaxResult;
        statistics[result] = statistics.GetValueOrDefault(result) + 1;
    }
}
