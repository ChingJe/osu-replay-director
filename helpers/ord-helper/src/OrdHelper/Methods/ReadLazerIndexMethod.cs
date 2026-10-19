using System.Text.Json;
using OrdHelper.Lazer;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>lazer.readIndex</c>: reads a copy of osu!lazer's database (<c>realmPath</c>) and writes
/// its index to <c>outPath</c>. Both must lie inside the cache folder: the helper writes
/// nothing else, and reads lazer's database only through a copy the caller made.
/// </summary>
internal sealed class ReadLazerIndexMethod : IHelperMethod
{
    public string Name => "lazer.readIndex";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        var request = MethodJson.Parse(parameters, ProtocolJson.Default.ReadIndexParams, Name);
        var realmPath = CachePaths.Resolve(context.State, request.RealmPath, Name, "realmPath");
        var outPath = CachePaths.Resolve(context.State, request.OutPath, Name, "outPath");
        if (string.Equals(realmPath, outPath, StringComparison.OrdinalIgnoreCase))
            throw HelperException.BadRequest($"{Name}: realmPath and outPath must differ");
        Directory.CreateDirectory(Path.GetDirectoryName(outPath)!);

        var result = LazerIndexWriter.Write(realmPath, outPath, context.ReportProgress, context.Cancellation);
        return JsonSerializer.SerializeToElement(result, ProtocolJson.Default.ReadIndexResult);
    }
}
