using osu.Game.Beatmaps;
using osu.Game.Rulesets.Difficulty;
using osu.Game.Rulesets.Difficulty.Skills;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu.Difficulty;
using osu.Game.Rulesets.Osu.Difficulty.Skills;
using osu.Game.Utils;
using OrdHelper.Protocol;

namespace OrdHelper.Performance;

/// <summary>
/// The difficulty of one beatmap under one set of mods, as osu!'s calculator computes it: of the
/// whole beatmap and, when asked for, its timed difficulty after each hit object, where an object
/// already sees the few after it, as in lazer's pp counter.
/// </summary>
internal sealed class DifficultyAnalysis
{
    /// <summary>
    /// Length of a strain section in osu!'s skills, in milliseconds of played time (the beatmap's
    /// time divided by the rate of DT, HT and the like).
    /// </summary>
    private const double SectionLength = 400;

    private readonly CapturingCalculator full;
    private readonly List<TimedDifficultyAttributes>? timed;

    private DifficultyAnalysis(
        CapturingCalculator full,
        OsuDifficultyAttributes attributes,
        List<TimedDifficultyAttributes>? timed,
        double clockRate,
        double gameplayOffset)
    {
        this.full = full;
        Attributes = attributes;
        this.timed = timed;
        ClockRate = clockRate;
        GameplayOffset = gameplayOffset;
        Maximum = new MaximumResults(full.PlayableBeatmap);
    }

    /// <summary>The difficulty of the whole beatmap.</summary>
    public OsuDifficultyAttributes Attributes { get; }

    /// <summary>The maximum statistics of the playable beatmap, and after each object.</summary>
    public MaximumResults Maximum { get; }

    /// <summary>How fast the mods play the beatmap (1.5 for DT).</summary>
    public double ClockRate { get; }

    /// <summary>
    /// What to add to the beatmap's times to put them on the gameplay timeline (24 ms for formats
    /// before v5, which <see cref="BeatmapInput.Load"/> reads without that offset).
    /// </summary>
    public double GameplayOffset { get; }

    /// <summary>The number of hit objects.</summary>
    public int ObjectCount => Maximum.ObjectCount;

    /// <summary>
    /// Computes the difficulty. Passing a token that can be cancelled also lifts the time limit
    /// osu!'s calculator otherwise sets itself (10 seconds), so every caller passes one.
    /// </summary>
    /// <param name="withTimed">also compute the timed difficulty after each hit object</param>
    public static DifficultyAnalysis Run(IWorkingBeatmap beatmap, Mod[] mods, bool withTimed, CancellationToken cancellation)
    {
        var full = new CapturingCalculator(beatmap);
        var attributes = (OsuDifficultyAttributes)full.Calculate(mods, cancellation);
        var timed = withTimed ? new CapturingCalculator(beatmap).CalculateTimed(mods, cancellation) : null;
        return new DifficultyAnalysis(
            full, attributes, timed, ModUtils.CalculateRateWithMods(mods),
            BeatmapInput.GameplayOffset(beatmap.Beatmap.BeatmapVersion));
    }

    /// <summary>
    /// The timed difficulty after <paramref name="objects"/> hit objects (1 to
    /// <see cref="ObjectCount"/>); the whole beatmap's for the last.
    /// </summary>
    public DifficultyAttributes AttributesAfter(int objects)
    {
        if (objects == ObjectCount)
            return Attributes;
        if (timed is null)
            throw new InvalidOperationException("The timed difficulty was not computed");
        return timed[objects - 1].Attributes;
    }

    /// <summary>
    /// The star rating after each hit object, at the object's start time (beatmap time, on the
    /// gameplay timeline).
    /// </summary>
    public IReadOnlyList<TimedValue> TimedStars()
    {
        if (timed is null)
            throw new InvalidOperationException("The timed difficulty was not computed");
        var hitObjects = full.PlayableBeatmap.HitObjects;
        return [.. timed.Select((entry, index) => new TimedValue(hitObjects[index].StartTime + GameplayOffset, PlayScorer.Finite(entry.Attributes.StarRating)))];
    }

    /// <summary>
    /// The strain graph: for each skill, the highest difficulty of an object in each section of
    /// 400 ms of played time. Sections are placed as osu!'s strain skills place them (ending at
    /// multiples of 400 ms of played time, an object exactly at the end belonging to the section
    /// it ends), but a section without objects is 0 here rather than the decayed strain osu!
    /// carries over: the graph shows the objects' own difficulty. The sections are those of the
    /// calculation; their start is given on the gameplay timeline.
    /// </summary>
    public StrainPeaks Strains()
    {
        var objects = full.DifficultyObjects;
        var skills = new Dictionary<string, double[]>();
        if (objects.Count == 0)
        {
            foreach (var skill in full.Skills)
                skills.TryAdd(SkillName(skill), []);
            return new StrainPeaks(SectionLength * ClockRate, GameplayOffset, skills);
        }
        // DifficultyHitObject.StartTime is already in played time.
        long firstSection = SectionOf(objects[0].StartTime);
        int sectionCount = (int)(SectionOf(objects[^1].StartTime) - firstSection + 1);
        foreach (var skill in full.Skills)
        {
            var peaks = new double[sectionCount];
            var values = skill.GetObjectDifficulties();
            for (var i = 0; i < values.Count && i < objects.Count; i++)
            {
                var section = (int)(SectionOf(objects[i].StartTime) - firstSection);
                peaks[section] = Math.Max(peaks[section], PlayScorer.Finite(values[i]));
            }
            skills.TryAdd(SkillName(skill), peaks);
        }
        // Section k covers (k - 1) * 400 to k * 400 of played time.
        var startTime = (firstSection - 1) * SectionLength * ClockRate + GameplayOffset;
        return new StrainPeaks(SectionLength * ClockRate, startTime, skills);
    }

    private static long SectionOf(double playedTime) => (long)Math.Ceiling(playedTime / SectionLength);

    /// <summary>osu!'s name of a skill in lower camel case; the aim skill without sliders is <c>aimNoSliders</c>.</summary>
    private static string SkillName(Skill skill) => skill switch
    {
        Aim aim => aim.IncludeSliders ? "aim" : "aimNoSliders",
        Speed => "speed",
        Flashlight => "flashlight",
        Reading => "reading",
        _ => char.ToLowerInvariant(skill.GetType().Name[0]) + skill.GetType().Name[1..],
    };
}
