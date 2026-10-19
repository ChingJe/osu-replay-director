using System.Text.Json;

namespace OrdHelper.Protocol;

/// <summary>
/// Writes the helper's messages, one JSON object per line (UTF-8, <c>\n</c>), to its output.
/// Safe to call from several threads: progress may be reported while a response is written.
/// </summary>
internal sealed class MessageWriter(Stream output)
{
    private readonly Lock gate = new();
    private static readonly byte[] NewLine = [(byte)'\n'];

    // Non-ASCII text (titles, file names) is written as is: the reader is a JSON parser, never HTML.
    private static readonly JsonWriterOptions Options = new()
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public void WriteResult(long id, JsonElement result) =>
        Write(writer =>
        {
            writer.WriteNumber("id", id);
            writer.WritePropertyName("result");
            result.WriteTo(writer);
        });

    public void WriteError(long id, string code, string message, JsonElement? data = null) =>
        Write(writer =>
        {
            writer.WriteNumber("id", id);
            writer.WriteStartObject("error");
            writer.WriteString("code", code);
            writer.WriteString("message", message);
            if (data is { } value)
            {
                writer.WritePropertyName("data");
                value.WriteTo(writer);
            }
            writer.WriteEndObject();
        });

    public void WriteProgress(long requestId, long done, long total, string phase) =>
        Write(writer =>
        {
            writer.WriteString("method", "progress");
            writer.WriteStartObject("params");
            writer.WriteNumber("requestId", requestId);
            writer.WriteNumber("done", done);
            writer.WriteNumber("total", total);
            writer.WriteString("phase", phase);
            writer.WriteEndObject();
        });

    private void Write(Action<Utf8JsonWriter> body)
    {
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer, Options))
        {
            writer.WriteStartObject();
            body(writer);
            writer.WriteEndObject();
        }
        lock (gate)
        {
            buffer.WriteTo(output);
            output.Write(NewLine);
            output.Flush();
        }
    }
}
