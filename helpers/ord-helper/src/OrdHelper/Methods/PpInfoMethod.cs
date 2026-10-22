using System.Text.Json;
using OrdHelper.Performance;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>pp.info</c>: the version of osu!'s calculators. Star ratings and pp computed by another
/// version may differ, so the application keeps its computed values under this version.
/// </summary>
internal sealed class PpInfoMethod : IHelperMethod
{
    public string Name => "pp.info";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        if (parameters.ValueKind != JsonValueKind.Object)
            throw HelperException.BadRequest($"{Name}: params must be an object");
        return JsonSerializer.SerializeToElement(new PpInfoResult(BeatmapInput.CalculatorVersion), ProtocolJson.Default.PpInfoResult);
    }
}
