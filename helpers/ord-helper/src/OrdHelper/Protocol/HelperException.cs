using System.Text.Json;

namespace OrdHelper.Protocol;

/// <summary>The error codes of the protocol, as they are sent.</summary>
internal static class HelperErrorCode
{
    /// <summary>An unknown method, or parameters of the wrong shape.</summary>
    public const string BadRequest = "BAD_REQUEST";
    public const string Cancelled = "CANCELLED";
    /// <summary>A file the request names does not exist.</summary>
    public const string NotFound = "NOT_FOUND";
    /// <summary>The database was written by a newer Realm than the one this helper uses.</summary>
    public const string RealmFormatNewer = "REALM_FORMAT_NEWER";
    /// <summary>A class or property the reader needs is missing or has another type; data: { missing }.</summary>
    public const string RealmSchemaUnsupported = "REALM_SCHEMA_UNSUPPORTED";
    /// <summary>Any other failure to open or read the database (for example an inconsistent copy).</summary>
    public const string RealmOpenFailed = "REALM_OPEN_FAILED";
    /// <summary>A <c>.osu</c> file cannot be parsed, or has no osu!standard hit objects.</summary>
    public const string InvalidBeatmap = "INVALID_BEATMAP";
    /// <summary>The computation of one item of a batch took longer than one may take.</summary>
    public const string TimeLimit = "TIME_LIMIT";
    /// <summary>There was not enough memory for one item of a batch, or for the others beside it.</summary>
    public const string OutOfMemory = "OUT_OF_MEMORY";
    public const string Internal = "INTERNAL";
}

/// <summary>A failure that is answered with a protocol error rather than <c>INTERNAL</c>.</summary>
internal sealed class HelperException(string code, string message, JsonElement? data = null)
    : Exception(message)
{
    public string Code { get; } = code;
    public JsonElement? ErrorData { get; } = data;

    public static HelperException BadRequest(string message) => new(HelperErrorCode.BadRequest, message);
}
