using System.Text.Json;
using OrdHelper.Protocol;

namespace OrdHelper.Tests;

public sealed class HostTests : IDisposable
{
    private readonly TempFolder folder = new();

    public void Dispose() => folder.Dispose();

    private static string ErrorCode(JsonElement response) =>
        response.GetProperty("error").GetProperty("code").GetString()!;

    private void Configure(HostHarness host, long id = 1) =>
        Assert.True(host.Call(id, "helper.configure", new { cacheDir = folder.Path }).TryGetProperty("result", out _));

    [Fact]
    public void AnswersTheHandshake()
    {
        using var host = new HostHarness();
        var result = host.Call(7, "helper.hello", new { protocol = HelperHost.ProtocolVersion }).GetProperty("result");
        Assert.Equal(HelperHost.ProtocolVersion, result.GetProperty("protocol").GetInt32());
        Assert.Equal("0.1.0", result.GetProperty("helperVersion").GetString());
        Assert.StartsWith("20.1.0", result.GetProperty("realmVersion").GetString(), StringComparison.Ordinal);
        Assert.Contains(".NET", result.GetProperty("runtime").GetString(), StringComparison.Ordinal);
        Assert.Equal(
            ["$/cancel", "helper.configure", "helper.hello", "helper.shutdown", "lazer.readIndex",
             "pp.difficulty", "pp.info", "pp.play", "pp.scores", "pp.stars"],
            result.GetProperty("methods").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public void RejectsUnknownMethodsAndMalformedParameters()
    {
        using var host = new HostHarness();
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(1, "no.such", new { })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(2, "helper.hello", new { protocol = "one" })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(3, "helper.hello", new { })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(4, "helper.configure", new { cacheDir = "relative/folder" })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(5, "lazer.readIndex", new { realmPath = folder.File("a"), outPath = 3 })));
        host.Send("{\"id\":6,\"method\":\"helper.hello\",\"params\":[]}");
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.ReceiveResponse(6)));
    }

    [Fact]
    public void IgnoresLinesThatAreNotRequests()
    {
        using var host = new HostHarness();
        host.Send("not json");
        host.Send("[1,2]");
        host.Send("{\"method\":\"unknown.notification\"}");
        host.Cancel(12345);
        Assert.True(host.Call(1, "helper.hello", new { protocol = 1 }).TryGetProperty("result", out _));
        Assert.Contains("not JSON", host.Log.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void ReadsTheIndexOnlyInsideTheCacheFolder()
    {
        using var host = new HostHarness();
        var realmPath = folder.File("snapshot.realm");
        var outPath = folder.File("lazer-index.ndjson");
        SyntheticLazerRealm.Create(realmPath);

        // Not configured yet.
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(1, "lazer.readIndex", new { realmPath, outPath })));
        Configure(host, 2);
        using var outside = new TempFolder();
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(3, "lazer.readIndex", new { realmPath, outPath = outside.File("index.ndjson") })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(4, "lazer.readIndex", new { realmPath = outside.File("x.realm"), outPath })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(5, "lazer.readIndex", new { realmPath = "snapshot.realm", outPath })));
        var escape = Path.Combine(folder.Path, "..", Path.GetFileName(outside.Path), "index.ndjson");
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(6, "lazer.readIndex", new { realmPath, outPath = escape })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(7, "lazer.readIndex", new { realmPath, outPath = realmPath })));
        Assert.Empty(outside.Entries());

        Assert.Equal(HelperErrorCode.NotFound, ErrorCode(host.Call(8, "lazer.readIndex", new { realmPath = folder.File("none.realm"), outPath })));

        host.Send(9, "lazer.readIndex", new { realmPath, outPath });
        var progress = new List<JsonElement>();
        JsonElement response;
        for (;;)
        {
            var message = host.Receive();
            if (!message.TryGetProperty("method", out _))
            {
                response = message;
                break;
            }
            progress.Add(message);
        }
        var result = response.GetProperty("result");
        Assert.Equal(2, result.GetProperty("counts").GetProperty("beatmapSets").GetInt32());
        Assert.Equal(3, result.GetProperty("counts").GetProperty("beatmaps").GetInt32());
        Assert.False(result.GetProperty("upgradedFormat").GetBoolean());
        Assert.True(result.GetProperty("schema").GetProperty("classes").TryGetProperty("Score", out _));
        Assert.True(File.Exists(outPath));
        Assert.NotEmpty(progress);
        Assert.All(progress, p =>
        {
            Assert.Equal("progress", p.GetProperty("method").GetString());
            Assert.Equal(9, p.GetProperty("params").GetProperty("requestId").GetInt64());
        });
    }

    [Fact]
    public void RefusesPathsThatLeadThroughALinkInsideTheCacheFolder()
    {
        using var host = new HostHarness();
        Configure(host);
        using var outside = new TempFolder();
        var realmPath = folder.File("snapshot.realm");
        SyntheticLazerRealm.Create(realmPath);
        Directory.CreateDirectory(folder.File("sub"));
        Links.Directory(Path.Combine(folder.Path, "sub", "link"), outside.Path);
        Links.File(folder.File("file-link.realm"), realmPath);

        var throughLink = Path.Combine(folder.Path, "sub", "link", "deeper", "index.ndjson");
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(2, "lazer.readIndex", new { realmPath, outPath = throughLink })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.Call(3, "lazer.readIndex", new { realmPath = folder.File("file-link.realm"), outPath = folder.File("i.ndjson") })));
        Assert.Empty(outside.Entries());
    }

    [Fact]
    public void AcceptsTheCacheFolderUnderItsRealPath()
    {
        // The cache folder is named through a link (like macOS's /var → /private/var); requests
        // may use either form.
        using var parent = new TempFolder();
        var linked = Path.Combine(parent.Path, "cache-link");
        Links.Directory(linked, folder.Path);
        using var host = new HostHarness();
        Assert.True(host.Call(1, "helper.configure", new { cacheDir = linked }).TryGetProperty("result", out _));
        var realmPath = folder.File("snapshot.realm");
        SyntheticLazerRealm.Create(realmPath);

        var viaReal = host.Call(2, "lazer.readIndex", new { realmPath, outPath = folder.File("a.ndjson") });
        Assert.True(viaReal.TryGetProperty("result", out _), viaReal.ToString());
        var viaLink = host.Call(3, "lazer.readIndex", new { realmPath = Path.Combine(linked, "snapshot.realm"), outPath = Path.Combine(linked, "b.ndjson") });
        Assert.True(viaLink.TryGetProperty("result", out _), viaLink.ToString());
    }

    [Fact]
    public void SendsTheSchemaProblemsWithTheError()
    {
        using var host = new HostHarness();
        Configure(host);
        var schema = SyntheticLazerRealm.Schema();
        schema["Ruleset"].Properties.RemoveAll(p => p.Name == "ShortName");
        schema["Ruleset"].Properties.Add(Realms.Schema.Property.Primitive("Name", Realms.RealmValueType.String, isPrimaryKey: true, isNullable: true));
        var realmPath = folder.File("snapshot.realm");
        // The generator keys rulesets by ShortName; with the key renamed it still works by position.
        SyntheticLazerRealm.Create(realmPath, schema);
        var error = host.Call(2, "lazer.readIndex", new { realmPath, outPath = folder.File("index.ndjson") }).GetProperty("error");
        Assert.Equal(HelperErrorCode.RealmSchemaUnsupported, error.GetProperty("code").GetString());
        Assert.Equal(["Ruleset.ShortName"], error.GetProperty("data").GetProperty("missing").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public void CancelsARunningAndAQueuedRequest()
    {
        var wait = new WaitMethod();
        using var host = new HostHarness(wait);
        host.Send(1, "test.wait", new { });
        Assert.True(wait.Started.Wait(TimeSpan.FromSeconds(10)));
        host.Send(2, "helper.hello", new { protocol = 1 });
        host.Cancel(2);
        host.Cancel(1);
        Assert.Equal(HelperErrorCode.Cancelled, ErrorCode(host.ReceiveResponse(1)));
        Assert.Equal(HelperErrorCode.Cancelled, ErrorCode(host.ReceiveResponse(2)));
        Assert.True(host.Call(3, "helper.hello", new { protocol = 1 }).TryGetProperty("result", out _));
    }

    [Fact]
    public void ShutsDownPromptlyEvenWhileARequestRuns()
    {
        var wait = new WaitMethod();
        using var host = new HostHarness(wait);
        host.Send(1, "test.wait", new { });
        Assert.True(wait.Started.Wait(TimeSpan.FromSeconds(10)));
        host.Send(2, "helper.hello", new { protocol = 1 });
        host.Send(3, "helper.shutdown", new { });
        Assert.Equal(HelperErrorCode.Cancelled, ErrorCode(host.ReceiveResponse(1)));
        Assert.Equal(HelperErrorCode.Cancelled, ErrorCode(host.ReceiveResponse(2)));
        Assert.Equal(JsonValueKind.Object, host.ReceiveResponse(3).GetProperty("result").ValueKind);
        Assert.True(host.WaitForExit(TimeSpan.FromSeconds(10)));
    }

    [Fact]
    public void EndsWhenTheInputEnds()
    {
        var wait = new WaitMethod();
        using var host = new HostHarness(wait);
        host.Send(1, "test.wait", new { });
        Assert.True(wait.Started.Wait(TimeSpan.FromSeconds(10)));
        host.EndInput();
        Assert.Equal(HelperErrorCode.Cancelled, ErrorCode(host.ReceiveResponse(1)));
        Assert.True(host.WaitForExit(TimeSpan.FromSeconds(10)));
    }

    [Fact]
    public void RejectsADuplicateId()
    {
        var wait = new WaitMethod();
        using var host = new HostHarness(wait);
        host.Send(1, "test.wait", new { });
        Assert.True(wait.Started.Wait(TimeSpan.FromSeconds(10)));
        host.Send(1, "helper.hello", new { protocol = 1 });
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(host.ReceiveResponse(1)));
        host.Cancel(1);
        Assert.Equal(HelperErrorCode.Cancelled, ErrorCode(host.ReceiveResponse(1)));
    }
}
