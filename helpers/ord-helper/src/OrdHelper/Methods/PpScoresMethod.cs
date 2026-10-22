using System.Text.Json;
using OrdHelper.Performance;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>pp.scores</c>: the star rating and pp of many finished plays, from their final judgement
/// counts (the statistics osu!lazer would hold for each, see <see cref="PlayScorer"/>). One
/// result per item, in order; failures as in <c>pp.stars</c>. Reports progress in items (phase
/// <c>scores</c>).
/// </summary>
internal sealed class PpScoresMethod : IHelperMethod
{
    public string Name => "pp.scores";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        var request = MethodJson.Parse(parameters, ProtocolJson.Default.PpScoresParams, Name);
        foreach (var score in request.Scores)
        {
            PlayScorer.Validate(score.Statistics, score.MaxCombo, Name);
            if (score.MaximumStatistics is { } stored)
                PlayScorer.Validate(stored, 0, Name);
        }
        var results = PpBatch.Run(
            request.Scores,
            context,
            "scores",
            (item, cancellation) =>
            {
                var beatmap = BeatmapInput.Load(item.Path, Name);
                var mods = BeatmapInput.Mods(item.Mods, Name);
                var analysis = DifficultyAnalysis.Run(beatmap, mods, withTimed: false, cancellation);
                // A lazer replay's own maximum statistics win over the beatmap's, as in lazer and
                // osu-tools: a play whose slider tails are not judged (ScoreV2, for example)
                // stores them as results that do not count toward the accuracy.
                var maximum = item.MaximumStatistics is { } stored
                    ? PlayScorer.Counts(stored)
                    : analysis.Maximum.Upto(analysis.ObjectCount);
                var pp = new PlayScorer(beatmap, mods).Pp(
                    analysis.Attributes,
                    maximum,
                    item.Statistics,
                    item.MaxCombo,
                    item.LegacyTotalScore,
                    legacyAccuracy: item.LegacyTotalScore is not null);
                return new PpScoresItem(true, PlayScorer.Finite(analysis.Attributes.StarRating), pp, null);
            },
            error => new PpScoresItem(false, null, null, error));
        return JsonSerializer.SerializeToElement(
            new PpScoresResult(BeatmapInput.CalculatorVersion, results),
            ProtocolJson.Default.PpScoresResult);
    }
}
