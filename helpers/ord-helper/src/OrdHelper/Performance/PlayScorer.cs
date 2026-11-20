using osu.Game.Beatmaps;
using osu.Game.Database;
using osu.Game.Rulesets.Difficulty;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu.Difficulty;
using osu.Game.Rulesets.Scoring;
using osu.Game.Scoring;
using OrdHelper.Protocol;

namespace OrdHelper.Performance;

/// <summary>
/// Turns judgement counts into pp with osu!'s own performance calculator: builds the
/// <c>ScoreInfo</c> osu!lazer would hold for the play and hands it over unchanged. Not safe for
/// use by several threads at once (the calculator keeps state while it runs).
/// </summary>
internal sealed class PlayScorer(WorkingBeatmap beatmap, Mod[] mods)
{
    private readonly OsuPerformanceCalculator calculator = new();
    private readonly ScoreProcessor processor = BeatmapInput.Ruleset.CreateScoreProcessor();

    /// <summary>
    /// pp of a play with these counts and highest combo against <paramref name="attributes"/>
    /// (the difficulty of the beatmap as far as it was played), whose maximum statistics are
    /// <paramref name="maximum"/>. A stable play passes its total score (ScoreV1) as
    /// <paramref name="legacyTotalScore"/>, from which lazer estimates its slider breaks.
    /// </summary>
    /// <param name="legacyAccuracy">
    /// Compute the accuracy as osu!lazer does for a score imported from stable: from the 300s,
    /// 100s, 50s and misses alone (a stable score records nothing else). Otherwise the accuracy
    /// is the statistics' share of <paramref name="maximum"/>, as lazer computes it for its own
    /// plays (slider ticks and tails count).
    /// </param>
    public double Pp(
        DifficultyAttributes attributes,
        IReadOnlyDictionary<HitResult, int> maximum,
        ScoreStatisticsParams statistics,
        int maxCombo,
        long? legacyTotalScore,
        bool legacyAccuracy)
    {
        var counts = Counts(statistics);
        double accuracy = legacyAccuracy
            ? StandardisedScoreMigrationTools.ComputeAccuracy(BasicCounts(statistics), BasicMaximum(statistics), processor)
            : StandardisedScoreMigrationTools.ComputeAccuracy(counts, maximum, processor);
        var score = new ScoreInfo(beatmap.BeatmapInfo, BeatmapInput.Ruleset.RulesetInfo)
        {
            Mods = mods,
            MaxCombo = maxCombo,
            Accuracy = accuracy,
            Statistics = counts,
            MaximumStatistics = new Dictionary<HitResult, int>(maximum),
            LegacyTotalScore = legacyTotalScore,
        };
        return Finite(calculator.Calculate(score, attributes).Total);
    }

    /// <summary>pp of an SS: every judgement its maximum result, full combo.</summary>
    public double SsPp(DifficultyAttributes attributes, IReadOnlyDictionary<HitResult, int> maximum)
    {
        var score = new ScoreInfo(beatmap.BeatmapInfo, BeatmapInput.Ruleset.RulesetInfo)
        {
            Mods = mods,
            MaxCombo = attributes.MaxCombo,
            Accuracy = 1,
            Statistics = new Dictionary<HitResult, int>(maximum),
        };
        return Finite(calculator.Calculate(score, attributes).Total);
    }

    /// <summary>
    /// The counts of the same play with full combo: misses become 300s, missed ticks hit, every
    /// slider tail hit; the 100s and 50s stay.
    /// </summary>
    public static ScoreStatisticsParams FullCombo(ScoreStatisticsParams statistics, IReadOnlyDictionary<HitResult, int> maximum) =>
        statistics with
        {
            Great = statistics.Great + statistics.Miss,
            Miss = 0,
            LargeTickHit = statistics.LargeTickHit + statistics.LargeTickMiss,
            LargeTickMiss = 0,
            SmallTickHit = statistics.SmallTickHit + statistics.SmallTickMiss,
            SmallTickMiss = 0,
            SliderTailHit = Math.Max(statistics.SliderTailHit, maximum.GetValueOrDefault(HitResult.SliderTailHit)),
        };

    /// <summary>
    /// The counts of the whole play with full combo, from the judgements made so far: as
    /// <see cref="FullCombo"/> against the whole beatmap's <paramref name="whole"/> maximum, and
    /// every hit object not yet judged (<paramref name="whole"/> minus <paramref name="judged"/>,
    /// the maximum of the objects judged so far) counted as a perfect hit. With every object
    /// judged this is <see cref="FullCombo"/>.
    /// </summary>
    public static ScoreStatisticsParams ProjectedFullCombo(
        ScoreStatisticsParams statistics,
        IReadOnlyDictionary<HitResult, int> judged,
        IReadOnlyDictionary<HitResult, int> whole)
    {
        int Remaining(HitResult result) => whole.GetValueOrDefault(result) - judged.GetValueOrDefault(result);
        var full = FullCombo(statistics, whole);
        return full with
        {
            Great = full.Great + Remaining(HitResult.Great),
            LargeTickHit = full.LargeTickHit + Remaining(HitResult.LargeTickHit),
            SmallTickHit = full.SmallTickHit + Remaining(HitResult.SmallTickHit),
        };
    }

    /// <summary>Rejects negative counts and combos.</summary>
    public static void Validate(ScoreStatisticsParams statistics, int maxCombo, string method)
    {
        int[] values =
        [
            statistics.Great, statistics.Ok, statistics.Meh, statistics.Miss, statistics.LargeTickHit,
            statistics.LargeTickMiss, statistics.SmallTickHit, statistics.SmallTickMiss, statistics.SliderTailHit, maxCombo,
        ];
        if (values.Any(value => value < 0))
            throw HelperException.BadRequest($"{method}: counts and combos must not be negative");
    }

    /// <summary>A value for the protocol: JSON has no NaN or infinity, so those become 0.</summary>
    public static double Finite(double value) => double.IsFinite(value) ? value : 0;

    /// <summary>The counts as osu!'s statistics.</summary>
    public static Dictionary<HitResult, int> Counts(ScoreStatisticsParams s) => new()
    {
        [HitResult.Great] = s.Great,
        [HitResult.Ok] = s.Ok,
        [HitResult.Meh] = s.Meh,
        [HitResult.Miss] = s.Miss,
        [HitResult.LargeTickHit] = s.LargeTickHit,
        [HitResult.LargeTickMiss] = s.LargeTickMiss,
        [HitResult.SmallTickHit] = s.SmallTickHit,
        [HitResult.SmallTickMiss] = s.SmallTickMiss,
        [HitResult.SliderTailHit] = s.SliderTailHit,
    };

    private static Dictionary<HitResult, int> BasicCounts(ScoreStatisticsParams s) => new()
    {
        [HitResult.Great] = s.Great,
        [HitResult.Ok] = s.Ok,
        [HitResult.Meh] = s.Meh,
        [HitResult.Miss] = s.Miss,
    };

    // What lazer's LegacyScoreDecoder.PopulateMaximumStatistics gives a stable score: every basic
    // judgement could have been the best one.
    private static Dictionary<HitResult, int> BasicMaximum(ScoreStatisticsParams s) => new()
    {
        [HitResult.Great] = s.Great + s.Ok + s.Meh + s.Miss,
    };
}
