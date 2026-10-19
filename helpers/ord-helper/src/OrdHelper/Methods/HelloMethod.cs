using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>
/// <c>helper.hello</c>: the handshake. Reports the helper's protocol version; the caller checks
/// that it matches its own and stops using the helper otherwise.
/// </summary>
internal sealed class HelloMethod(Func<IReadOnlyList<string>> methodNames) : IHelperMethod
{
    public string Name => "helper.hello";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        MethodJson.Parse(parameters, ProtocolJson.Default.HelloParams, Name);
        var result = new HelloResult(
            HelperHost.ProtocolVersion,
            HelperVersion,
            RealmVersion,
            $"{RuntimeInformation.FrameworkDescription} {RuntimeInformation.RuntimeIdentifier}",
            methodNames());
        return JsonSerializer.SerializeToElement(result, ProtocolJson.Default.HelloResult);
    }

    public static string HelperVersion => InformationalVersion(typeof(HelloMethod).Assembly);

    public static string RealmVersion => InformationalVersion(typeof(Realms.Realm).Assembly);

    private static string InformationalVersion(Assembly assembly)
    {
        var version =
            assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? assembly.GetName().Version?.ToString()
            ?? "unknown";
        // Drop build metadata such as "+<commit>".
        var plus = version.IndexOf('+');
        return plus < 0 ? version : version[..plus];
    }
}
