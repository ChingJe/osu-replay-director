using osu.Game.Beatmaps;
using osu.Game.Rulesets.Difficulty.Preprocessing;
using osu.Game.Rulesets.Difficulty.Skills;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu.Difficulty;

namespace OrdHelper.Performance;

/// <summary>
/// osu!'s own difficulty calculator, unchanged, keeping what it builds along the way: the
/// playable beatmap (the beatmap with the mods applied), the difficulty objects and the skills
/// that processed them, which give the strain graph. The same approach as osu-tools' GUI
/// (<c>ExtendedOsuDifficultyCalculator</c>, MIT).
/// </summary>
internal sealed class CapturingCalculator(IWorkingBeatmap beatmap)
    : OsuDifficultyCalculator(BeatmapInput.Ruleset.RulesetInfo, beatmap)
{
    /// <summary>The skills of the last calculation, after processing every difficulty object.</summary>
    public Skill[] Skills { get; private set; } = [];

    /// <summary>
    /// The difficulty objects of the last calculation, in the order the skills processed them
    /// (the order of <c>DifficultyCalculator.SortObjects</c>): the n-th value of each skill's
    /// <c>GetObjectDifficulties</c> belongs to the n-th object here.
    /// </summary>
    public IReadOnlyList<DifficultyHitObject> DifficultyObjects { get; private set; } = [];

    /// <summary>The beatmap of the last calculation with its mods applied.</summary>
    public IBeatmap PlayableBeatmap => Beatmap;

    protected override Skill[] CreateSkills(IBeatmap beatmap, Mod[] mods)
    {
        Skills = base.CreateSkills(beatmap, mods);
        return Skills;
    }

    protected override IEnumerable<DifficultyHitObject> CreateDifficultyHitObjects(IBeatmap beatmap, Mod[] mods)
    {
        var objects = base.CreateDifficultyHitObjects(beatmap, mods).ToList();
        DifficultyObjects = [.. SortObjects(objects)];
        return objects;
    }
}
