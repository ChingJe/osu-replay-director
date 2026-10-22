using System.Text.Json;
using OrdHelper.Performance;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>pp.play</c>: the pp of a play over time. Each snapshot is computed against the beatmap cut
/// after its <c>objects</c> hit objects (the whole beatmap once every object is judged), so a
/// failed play's last point is the pp of the part played. The FC pp keeps that cut and turns
/// the play's misses into 300s; the SS pp is the whole beatmap's.
/// </summary>
internal sealed class PpPlayMethod : IHelperMethod
{
    public string Name => "pp.play";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        var request = MethodJson.Parse(parameters, ProtocolJson.Default.PpPlayParams, Name);
        double previousTime = double.NegativeInfinity;
        foreach (var snapshot in request.Snapshots)
        {
            PlayScorer.Validate(snapshot.Statistics, snapshot.MaxCombo, Name);
            if (!double.IsFinite(snapshot.Time) || snapshot.Time < previousTime)
                throw HelperException.BadRequest($"{Name}: snapshots must be in time order");
            previousTime = snapshot.Time;
        }
        var beatmap = BeatmapInput.Load(request.Path, Name);
        var mods = BeatmapInput.Mods(request.Mods, Name);
        var analysis = DifficultyAnalysis.Run(beatmap, mods, withTimed: true, context.Cancellation);
        if (request.Snapshots.Any(snapshot => snapshot.Objects < 1 || snapshot.Objects > analysis.ObjectCount))
            throw HelperException.BadRequest($"{Name}: objects must be between 1 and the beatmap's {analysis.ObjectCount} hit objects");

        var scorer = new PlayScorer(beatmap, mods);
        var points = new List<PlayPerformancePoint>(request.Snapshots.Count);
        foreach (var snapshot in request.Snapshots)
        {
            context.Cancellation.ThrowIfCancellationRequested();
            var attributes = analysis.AttributesAfter(snapshot.Objects);
            var pp = scorer.Pp(
                attributes,
                analysis.Maximum.Upto(snapshot.Objects),
                snapshot.Statistics,
                snapshot.MaxCombo,
                snapshot.LegacyTotalScore,
                legacyAccuracy: snapshot.LegacyTotalScore is not null);
            points.Add(new PlayPerformancePoint(snapshot.Time, PlayScorer.Finite(attributes.StarRating), pp));
        }

        double fcPp = 0;
        if (request.Snapshots.Count > 0)
        {
            var last = request.Snapshots[^1];
            var attributes = analysis.AttributesAfter(last.Objects);
            var maximum = analysis.Maximum.Upto(last.Objects);
            // A full combo has no slider breaks to estimate, so the total score is left out.
            fcPp = scorer.Pp(
                attributes,
                maximum,
                PlayScorer.FullCombo(last.Statistics, maximum),
                attributes.MaxCombo,
                legacyTotalScore: null,
                legacyAccuracy: last.LegacyTotalScore is not null);
        }
        var ssPp = scorer.SsPp(analysis.Attributes, analysis.Maximum.Upto(analysis.ObjectCount));
        var result = new PlayPerformance(points, points.Count > 0 ? points[^1].Pp : 0, fcPp, ssPp, BeatmapInput.CalculatorVersion);
        return JsonSerializer.SerializeToElement(result, ProtocolJson.Default.PlayPerformance);
    }
}
