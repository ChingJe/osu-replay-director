using System.Collections.Concurrent;
using System.Text.Json;
using OrdHelper.Methods;

namespace OrdHelper.Protocol;

/// <summary>
/// The helper's message loop. Requests arrive on the input as newline-delimited JSON (a subset
/// of JSON-RPC 2.0 without the "jsonrpc" member) and are handled one at a time, in order, on
/// the thread that calls <see cref="Run"/>. A separate thread reads the input, so that
/// <c>$/cancel</c> reaches a request while it runs, or while it waits for its turn.
/// </summary>
internal sealed class HelperHost
{
    /// <summary>The protocol version; raised whenever the shape of an existing method changes.</summary>
    public const int ProtocolVersion = 1;

    private const string CancelMethod = "$/cancel";
    private const string ShutdownMethod = "helper.shutdown";

    private readonly TextReader input;
    private readonly MessageWriter writer;
    private readonly TextWriter log;
    private readonly HelperState state = new();
    private readonly Dictionary<string, IHelperMethod> methods;
    private readonly BlockingCollection<Request> queue = new();
    private readonly ConcurrentDictionary<long, CancellationTokenSource> pending = new();
    /// <summary>Held while a pending request's source is cancelled, or removed and disposed.</summary>
    private readonly Lock cancelGate = new();

    private sealed record Request(long Id, string Method, JsonElement Params, CancellationTokenSource Cancellation);

    /// <param name="extraMethods">methods besides the built-in ones (tests use this)</param>
    public HelperHost(TextReader input, Stream output, TextWriter log, IEnumerable<IHelperMethod>? extraMethods = null)
    {
        this.input = input;
        writer = new MessageWriter(output);
        this.log = log;
        IHelperMethod[] all =
        [
            new HelloMethod(() => MethodNames),
            new ConfigureMethod(),
            new ReadLazerIndexMethod(),
            new PpInfoMethod(),
            new PpStarsMethod(),
            new PpScoresMethod(),
            new PpDifficultyMethod(),
            new PpPlayMethod(),
        ];
        methods = all.Concat(extraMethods ?? []).ToDictionary(method => method.Name, StringComparer.Ordinal);
    }

    private IReadOnlyList<string> MethodNames =>
        [.. methods.Keys.Append(ShutdownMethod).Append(CancelMethod).Order(StringComparer.Ordinal)];

    /// <summary>Handles requests until <c>helper.shutdown</c> or the end of the input.</summary>
    public void Run()
    {
        var reader = new Thread(ReadInput) { IsBackground = true, Name = "input" };
        reader.Start();
        foreach (var request in queue.GetConsumingEnumerable())
        {
            Handle(request);
            if (request.Method == ShutdownMethod)
                break;
        }
    }

    private void Handle(Request request)
    {
        try
        {
            request.Cancellation.Token.ThrowIfCancellationRequested();
            if (request.Method == ShutdownMethod)
            {
                writer.WriteResult(request.Id, MethodJson.Empty);
                return;
            }
            if (!methods.TryGetValue(request.Method, out var method))
                throw HelperException.BadRequest($"Unknown method: {request.Method}");
            var context = new RequestContext(request.Id, state, writer, request.Cancellation.Token);
            writer.WriteResult(request.Id, method.Invoke(request.Params, context));
        }
        catch (OperationCanceledException)
        {
            writer.WriteError(request.Id, HelperErrorCode.Cancelled, "The request was cancelled");
        }
        catch (HelperException error)
        {
            writer.WriteError(request.Id, error.Code, error.Message, error.ErrorData);
        }
        catch (Exception error)
        {
            log.WriteLine($"{request.Method} (id {request.Id}) failed: {error}");
            writer.WriteError(request.Id, HelperErrorCode.Internal, error.Message);
        }
        finally
        {
            // Under the gate, so that a $/cancel arriving now never cancels a disposed source.
            lock (cancelGate)
            {
                pending.TryRemove(request.Id, out _);
                request.Cancellation.Dispose();
            }
        }
    }

    private void ReadInput()
    {
        var shutDown = false;
        try
        {
            while (!shutDown && input.ReadLine() is { } line)
                shutDown = line.Length > 0 && !Accept(line);
        }
        catch (Exception error)
        {
            log.WriteLine($"Reading the input failed: {error.Message}");
        }
        // The end of the input (the caller went away) ends the helper like helper.shutdown.
        if (!shutDown)
            CancelAll();
        queue.CompleteAdding();
    }

    /// <summary>Takes one input line; false once nothing more is to be read (after shutdown).</summary>
    private bool Accept(string line)
    {
        JsonElement message;
        try
        {
            using var document = JsonDocument.Parse(line);
            message = document.RootElement.Clone();
        }
        catch (JsonException error)
        {
            log.WriteLine($"Ignored a line that is not JSON: {error.Message}");
            return true;
        }
        if (message.ValueKind != JsonValueKind.Object
            || !message.TryGetProperty("method", out var methodElement)
            || methodElement.ValueKind != JsonValueKind.String)
        {
            log.WriteLine("Ignored a message without a method");
            return true;
        }
        var method = methodElement.GetString()!;
        var parameters = message.TryGetProperty("params", out var p) ? p : default;

        if (!message.TryGetProperty("id", out var idElement) || !idElement.TryGetInt64(out var id))
        {
            // A notification: only $/cancel is known.
            if (method == CancelMethod && parameters.ValueKind == JsonValueKind.Object
                && parameters.TryGetProperty("id", out var target) && target.TryGetInt64(out var targetId))
            {
                lock (cancelGate)
                {
                    if (pending.TryGetValue(targetId, out var source))
                        source.Cancel();
                }
            }
            else
            {
                log.WriteLine($"Ignored the notification {method}");
            }
            return true;
        }

        // A shutdown stops what runs and what waits, so that it is answered promptly.
        var shutDown = method == ShutdownMethod;
        if (shutDown)
            CancelAll();
        var cancellation = new CancellationTokenSource();
        if (!pending.TryAdd(id, cancellation))
        {
            cancellation.Dispose();
            writer.WriteError(id, HelperErrorCode.BadRequest, $"The id {id} is already in use");
            return true;
        }
        queue.Add(new Request(id, method, parameters, cancellation));
        return !shutDown;
    }

    private void CancelAll()
    {
        lock (cancelGate)
        {
            foreach (var source in pending.Values)
                source.Cancel();
        }
    }
}
