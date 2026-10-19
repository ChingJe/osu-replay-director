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
internal sealed partial class ProtocolJson : JsonSerializerContext;
