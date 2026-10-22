using System.Text.Json;
using OrdHelper.Performance;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>pp.difficulty</c>: one difficulty under some mods: its star rating, maximum combo, the pp
/// of an SS, the star rating after each hit object and the strain graph.
/// </summary>
internal sealed class PpDifficultyMethod : IHelperMethod
{
    public string Name => "pp.difficulty";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        var request = MethodJson.Parse(parameters, ProtocolJson.Default.PpBeatmapParams, Name);
        var beatmap = BeatmapInput.Load(request.Path, Name);
        var mods = BeatmapInput.Mods(request.Mods, Name);
        var analysis = DifficultyAnalysis.Run(beatmap, mods, withTimed: true, context.Cancellation);
        var ssPp = new PlayScorer(beatmap, mods).SsPp(analysis.Attributes, analysis.Maximum.Upto(analysis.ObjectCount));
        var result = new DifficultyPerformance(
            PlayScorer.Finite(analysis.Attributes.StarRating),
            analysis.Attributes.MaxCombo,
            ssPp,
            analysis.TimedStars(),
            analysis.Strains(),
            BeatmapInput.CalculatorVersion);
        return JsonSerializer.SerializeToElement(result, ProtocolJson.Default.DifficultyPerformance);
    }
}
