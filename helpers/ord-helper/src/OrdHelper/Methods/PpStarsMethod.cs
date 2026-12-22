using System.Text.Json;
using OrdHelper.Performance;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>pp.stars</c>: the star rating and maximum combo of many difficulties, each under its own
/// mods (the library asks for every difficulty with no mods). One result per item, in order; an
/// item that fails (NOT_FOUND, INVALID_BEATMAP, BAD_REQUEST for unknown mods, TIME_LIMIT,
/// OUT_OF_MEMORY, INTERNAL) does not fail the others. Reports progress in items (phase <c>stars</c>).
/// </summary>
internal sealed class PpStarsMethod : IHelperMethod
{
    public string Name => "pp.stars";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        var request = MethodJson.Parse(parameters, ProtocolJson.Default.PpStarsParams, Name);
        var results = PpBatch.Run(
            request.Beatmaps,
            context,
            "stars",
            (item, cancellation) =>
            {
                var beatmap = BeatmapInput.Load(item.Path, Name);
                var mods = BeatmapInput.Mods(item.Mods, Name);
                var analysis = DifficultyAnalysis.Run(beatmap, mods, withTimed: false, cancellation);
                return new PpStarsItem(true, PlayScorer.Finite(analysis.Attributes.StarRating), analysis.Attributes.MaxCombo, null);
            },
            error => new PpStarsItem(false, null, null, error));
        return JsonSerializer.SerializeToElement(
            new PpStarsResult(BeatmapInput.CalculatorVersion, results),
            ProtocolJson.Default.PpStarsResult);
    }
}
