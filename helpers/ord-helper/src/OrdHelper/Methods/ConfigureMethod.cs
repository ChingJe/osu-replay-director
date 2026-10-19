using System.Text.Json;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>helper.configure</c>: sets the cache folder, the only folder the helper may write in.
/// Every path a later request names must lie inside it.
/// </summary>
internal sealed class ConfigureMethod : IHelperMethod
{
    public string Name => "helper.configure";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        var request = MethodJson.Parse(parameters, ProtocolJson.Default.ConfigureParams, Name);
        if (!Path.IsPathFullyQualified(request.CacheDir))
            throw HelperException.BadRequest($"{Name}: cacheDir must be an absolute path");
        context.State.CacheDir = Path.TrimEndingDirectorySeparator(Path.GetFullPath(request.CacheDir));
        return MethodJson.Empty;
    }
}
