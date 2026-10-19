using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using OrdHelper.Methods;
using OrdHelper.Protocol;

namespace OrdHelper.Tests;

/// <summary>Runs a <see cref="HelperHost"/> on its own thread and talks to it line by line.</summary>
internal sealed class HostHarness : IDisposable
{
    private readonly LineReader input = new();
    private readonly LineStream output = new();
    private readonly Thread thread;

    public StringWriter Log { get; } = new();

    public HostHarness(params IHelperMethod[] extraMethods)
    {
        var host = new HelperHost(input, output, TextWriter.Synchronized(Log), extraMethods);
        thread = new Thread(host.Run) { IsBackground = true };
        thread.Start();
    }

    public void Send(string line) => input.Add(line);

    public void Send(long id, string method, object parameters) =>
        Send(JsonSerializer.Serialize(new { id, method, @params = parameters }));

    public void Cancel(long id) => Send(JsonSerializer.Serialize(new { method = "$/cancel", @params = new { id } }));

    /// <summary>The next message the host wrote.</summary>
    public JsonElement Receive()
    {
        if (!output.Lines.TryTake(out var line, TimeSpan.FromSeconds(20)))
            throw new TimeoutException("The host sent nothing");
        return JsonDocument.Parse(line).RootElement.Clone();
    }

    /// <summary>The response to <paramref name="id"/>, skipping progress notifications.</summary>
    public JsonElement ReceiveResponse(long id)
    {
        for (;;)
        {
            var message = Receive();
            if (message.TryGetProperty("method", out _))
                continue;
            Assert.Equal(id, message.GetProperty("id").GetInt64());
            return message;
        }
    }

    public JsonElement Call(long id, string method, object parameters)
    {
        Send(id, method, parameters);
        return ReceiveResponse(id);
    }

    public bool WaitForExit(TimeSpan timeout) => thread.Join(timeout);

    public void EndInput() => input.Complete();

    public void Dispose()
    {
        input.Complete();
        thread.Join(TimeSpan.FromSeconds(10));
    }

    private sealed class LineReader : TextReader
    {
        private readonly BlockingCollection<string> lines = new();

        public void Add(string line) => lines.Add(line);

        public void Complete() => lines.CompleteAdding();

        public override string? ReadLine() => lines.TryTake(out var line, Timeout.Infinite) ? line : null;
    }

    private sealed class LineStream : Stream
    {
        private readonly MemoryStream current = new();

        public BlockingCollection<string> Lines { get; } = new();

        public override void Write(byte[] buffer, int offset, int count) => Write(buffer.AsSpan(offset, count));

        public override void Write(ReadOnlySpan<byte> buffer)
        {
            foreach (var b in buffer)
            {
                if (b == '\n')
                {
                    Lines.Add(Encoding.UTF8.GetString(current.ToArray()));
                    current.SetLength(0);
                }
                else
                {
                    current.WriteByte(b);
                }
            }
        }

        public override void Flush() { }
        public override bool CanRead => false;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
    }
}

/// <summary>A test method that runs until it is cancelled, to test cancellation and shutdown.</summary>
internal sealed class WaitMethod : IHelperMethod
{
    public ManualResetEventSlim Started { get; } = new();

    public string Name => "test.wait";

    public JsonElement Invoke(JsonElement parameters, RequestContext context)
    {
        Started.Set();
        context.Cancellation.WaitHandle.WaitOne(TimeSpan.FromSeconds(30));
        context.Cancellation.ThrowIfCancellationRequested();
        return MethodJson.Empty;
    }
}
