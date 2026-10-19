using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using OrdHelper.Protocol;

namespace OrdHelper.Methods;

/// <summary>One method of the protocol. Methods run one at a time, in the order they arrive.</summary>
internal interface IHelperMethod
{
    string Name { get; }

    /// <summary>Handles a request; throws <see cref="HelperException"/> for protocol errors.</summary>
    JsonElement Invoke(JsonElement parameters, RequestContext context);
}

/// <summary>What a method gets besides its parameters.</summary>
internal sealed class RequestContext(
    long id,
    HelperState state,
    MessageWriter writer,
    CancellationToken cancellation)
{
    public long Id { get; } = id;
    public HelperState State { get; } = state;
    public CancellationToken Cancellation { get; } = cancellation;

    /// <summary>Sends a <c>progress</c> notification for this request.</summary>
    public void ReportProgress(long done, long total, string phase) =>
        writer.WriteProgress(Id, done, total, phase);
}

/// <summary>State kept between requests.</summary>
internal sealed class HelperState
{
    /// <summary>The only folder the helper writes in, set by <c>helper.configure</c>.</summary>
    public string? CacheDir { get; set; }

    /// <summary>The cache folder with the links in its own path followed.</summary>
    public string? CacheDirReal { get; set; }
}

internal static class MethodJson
{
    /// <summary>Reads a method's parameters; a missing or mistyped field is a BAD_REQUEST.</summary>
    public static T Parse<T>(JsonElement parameters, JsonTypeInfo<T> type, string method)
    {
        try
        {
            if (parameters.ValueKind != JsonValueKind.Object)
                throw HelperException.BadRequest($"{method}: params must be an object");
            return JsonSerializer.Deserialize(parameters, type)
                ?? throw HelperException.BadRequest($"{method}: params must be an object");
        }
        catch (JsonException error)
        {
            throw HelperException.BadRequest($"{method}: invalid params ({error.Message})");
        }
    }

    public static JsonElement Empty => JsonSerializer.SerializeToElement(new EmptyObject(), ProtocolJson.Default.EmptyObject);
}
