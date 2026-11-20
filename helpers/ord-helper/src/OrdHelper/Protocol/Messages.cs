using System.Text.Json;
using System.Text.Json.Serialization;

namespace OrdHelper.Protocol;

// The parameters and results of the methods. The shapes are fixed by the protocol (version
// HelperHost.ProtocolVersion) and mirrored in packages/server/src/helper/protocol.ts.

internal sealed record HelloParams
{
    public required int Protocol { get; init; }
}

internal sealed record HelloResult(
    int Protocol,
    string HelperVersion,
    string RealmVersion,
    string Runtime,
    IReadOnlyList<string> Methods);

internal sealed record ConfigureParams
{
    public required string CacheDir { get; init; }
}

internal sealed record ReadIndexParams
{
    public required string RealmPath { get; init; }
    public required string OutPath { get; init; }
}

internal sealed record LazerCounts(int BeatmapSets, int Beatmaps, int Skins, int Scores, int Files);

internal sealed record LazerSchemaSummary(
    IReadOnlyDictionary<string, IReadOnlyList<string>> Classes,
    IReadOnlyList<string> UnknownProperties);

internal sealed record ReadIndexResult(
    LazerCounts Counts,
    LazerSchemaSummary Schema,
    bool UpgradedFormat,
    long ElapsedMs);

internal sealed record CancelParams
{
    public required long Id { get; init; }
}

internal sealed record SchemaErrorData(IReadOnlyList<string> Missing);

internal sealed record EmptyObject;

// ---- pp.* -------------------------------------------------------------------------------------

/// <summary>
/// A <c>.osu</c> file (absolute; only read) and the mods to compute it under, as lazer's
/// <c>APIMod</c> JSON (<c>{ acronym, settings? }</c>), kept as JSON for lazer's own reader.
/// </summary>
internal record PpBeatmapParams
{
    public required string Path { get; init; }
    public required JsonElement Mods { get; init; }
}

/// <summary>Judgement counts under lazer's <c>HitResult</c> names, in lower camel case.</summary>
internal sealed record ScoreStatisticsParams
{
    public required int Great { get; init; }
    public required int Ok { get; init; }
    public required int Meh { get; init; }
    public required int Miss { get; init; }
    public required int LargeTickHit { get; init; }
    public required int LargeTickMiss { get; init; }
    public required int SmallTickHit { get; init; }
    public required int SmallTickMiss { get; init; }
    public required int SliderTailHit { get; init; }
}

internal sealed record PpScoreParams : PpBeatmapParams
{
    public required ScoreStatisticsParams Statistics { get; init; }
    /// <summary>
    /// The maximum statistics a lazer replay stores, when it has them: lazer computes the play's
    /// accuracy against these rather than against the beatmap.
    /// </summary>
    public ScoreStatisticsParams? MaximumStatistics { get; init; }
    public required int MaxCombo { get; init; }
    public long? LegacyTotalScore { get; init; }
}

internal sealed record PpStarsParams
{
    public required IReadOnlyList<PpBeatmapParams> Beatmaps { get; init; }
}

internal sealed record PpScoresParams
{
    public required IReadOnlyList<PpScoreParams> Scores { get; init; }
}

internal sealed record ScoreSnapshotParams
{
    public required double Time { get; init; }
    public required int Objects { get; init; }
    public required int MaxCombo { get; init; }
    public required ScoreStatisticsParams Statistics { get; init; }
    public long? LegacyTotalScore { get; init; }
}

internal sealed record PpPlayParams : PpBeatmapParams
{
    public required IReadOnlyList<ScoreSnapshotParams> Snapshots { get; init; }
}

internal sealed record PpInfoResult(string CalculatorVersion);

internal sealed record PpItemError(string Code, string Message);

/// <summary>One item of <c>pp.stars</c>: the values when <c>ok</c>, else the error.</summary>
internal sealed record PpStarsItem(
    bool Ok,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? StarRating,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MaxCombo,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PpItemError? Error);

internal sealed record PpStarsResult(string CalculatorVersion, IReadOnlyList<PpStarsItem> Results);

/// <summary>One item of <c>pp.scores</c>: the values when <c>ok</c>, else the error.</summary>
internal sealed record PpScoresItem(
    bool Ok,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? StarRating,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Pp,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] PpItemError? Error);

internal sealed record PpScoresResult(string CalculatorVersion, IReadOnlyList<PpScoresItem> Results);

internal sealed record TimedValue(double Time, double Value);

internal sealed record StrainPeaks(double SectionMs, double StartTime, IReadOnlyDictionary<string, double[]> Skills);

internal sealed record DifficultyPerformance(
    double StarRating,
    int MaxCombo,
    double SsPp,
    IReadOnlyList<TimedValue> TimedStars,
    StrainPeaks Strains,
    string CalculatorVersion);

/// <param name="FcPp">
/// The pp the whole play would get if it were a full combo from here on: the judgements so far
/// with misses turned into 300s and everything not yet judged perfect, against the whole beatmap
/// (so it starts at most at the SS pp and never rises).
/// </param>
internal sealed record PlayPerformancePoint(double Time, double StarRating, double Pp, double FcPp);

internal sealed record PlayPerformance(
    IReadOnlyList<PlayPerformancePoint> Points,
    double FinalPp,
    double FcPp,
    double SsPp,
    string CalculatorVersion);

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    DictionaryKeyPolicy = JsonKnownNamingPolicy.Unspecified,
    RespectRequiredConstructorParameters = true,
    RespectNullableAnnotations = true)]
[JsonSerializable(typeof(HelloParams))]
[JsonSerializable(typeof(HelloResult))]
[JsonSerializable(typeof(ConfigureParams))]
[JsonSerializable(typeof(ReadIndexParams))]
[JsonSerializable(typeof(ReadIndexResult))]
[JsonSerializable(typeof(LazerSchemaSummary))]
[JsonSerializable(typeof(CancelParams))]
[JsonSerializable(typeof(SchemaErrorData))]
[JsonSerializable(typeof(EmptyObject))]
[JsonSerializable(typeof(PpBeatmapParams))]
[JsonSerializable(typeof(PpStarsParams))]
[JsonSerializable(typeof(PpScoresParams))]
[JsonSerializable(typeof(PpPlayParams))]
[JsonSerializable(typeof(PpInfoResult))]
[JsonSerializable(typeof(PpStarsResult))]
[JsonSerializable(typeof(PpScoresResult))]
[JsonSerializable(typeof(DifficultyPerformance))]
[JsonSerializable(typeof(PlayPerformance))]
internal sealed partial class ProtocolJson : JsonSerializerContext;
