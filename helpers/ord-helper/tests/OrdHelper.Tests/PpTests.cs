using System.Text.Json;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.IO;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Osu.Mods;
using osu.Game.Rulesets.Scoring;
using OrdHelper.Methods;
using OrdHelper.Performance;
using OrdHelper.Protocol;

namespace OrdHelper.Tests;

/// <summary>The <c>pp.*</c> methods on synthetic beatmaps, through the host as the application calls them.</summary>
public sealed class PpTests : IDisposable
{
    private readonly TempFolder folder = new();
    private readonly HostHarness host = new();
    private long nextId = 1;

    public PpTests()
    {
        Assert.True(host.Call(nextId++, "helper.configure", new { cacheDir = folder.Path }).TryGetProperty("result", out _));
    }

    public void Dispose()
    {
        host.Dispose();
        folder.Dispose();
    }

    private string Write(string name, string content)
    {
        var path = folder.File(name);
        File.WriteAllText(path, content);
        return path;
    }

    private JsonElement Call(string method, object parameters) => host.Call(nextId++, method, parameters);

    private JsonElement Result(string method, object parameters)
    {
        var response = Call(method, parameters);
        Assert.True(response.TryGetProperty("result", out var result), response.ToString());
        return result;
    }

    private static string ErrorCode(JsonElement response) => response.GetProperty("error").GetProperty("code").GetString()!;

    private static object[] NoMods => [];

    /// <summary>
    /// The star rating osu!'s calculator gives for the file, called the way osu-tools calls it:
    /// read with <c>LegacyDifficultyCalculatorBeatmapDecoder</c> (no offset for formats before v5).
    /// </summary>
    private static (double Stars, int MaxCombo) Official(string path, params Mod[] mods)
    {
        using var stream = File.OpenRead(path);
        using var reader = new LineBufferedReader(stream);
        var header = reader.ReadLine()!;
        var version = int.Parse(header[(header.LastIndexOf('v') + 1)..], System.Globalization.CultureInfo.InvariantCulture);
        var beatmap = new LegacyDifficultyCalculatorBeatmapDecoder(version).Decode(reader);
        var ruleset = new OsuRuleset();
        beatmap.BeatmapInfo.Ruleset = ruleset.RulesetInfo;
        var attributes = ruleset.CreateDifficultyCalculator(new FlatWorkingBeatmap(beatmap)).Calculate(mods);
        return (attributes.StarRating, attributes.MaxCombo);
    }

    private static object Statistics(int great = 0, int ok = 0, int meh = 0, int miss = 0, int largeTickHit = 0,
        int largeTickMiss = 0, int smallTickHit = 0, int smallTickMiss = 0, int sliderTailHit = 0) =>
        new { great, ok, meh, miss, largeTickHit, largeTickMiss, smallTickHit, smallTickMiss, sliderTailHit };

    [Fact]
    public void ReportsTheCalculatorVersion()
    {
        var version = Result("pp.info", new { }).GetProperty("calculatorVersion").GetString();
        Assert.Equal("2026.1204.0", version);
        var methods = Result("helper.hello", new { protocol = 1 }).GetProperty("methods").EnumerateArray().Select(e => e.GetString());
        Assert.Equal(
            ["$/cancel", "helper.configure", "helper.hello", "helper.shutdown", "lazer.readIndex",
             "pp.difficulty", "pp.info", "pp.play", "pp.scores", "pp.stars"],
            methods);
    }

    [Fact]
    public void ComputesStarRatingsLikeOsuItself()
    {
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps());
        var result = Result("pp.stars", new
        {
            beatmaps = new object[]
            {
                new { path, mods = NoMods },
                new { path, mods = new object[] { new { acronym = "DT" } } },
                new { path, mods = new object[] { new { acronym = "HR" }, new { acronym = "DT", settings = new { speed_change = 1.2 } } } },
            },
        });
        Assert.Equal("2026.1204.0", result.GetProperty("calculatorVersion").GetString());
        var items = result.GetProperty("results").EnumerateArray().ToArray();
        Assert.Equal(3, items.Length);
        Assert.All(items, item => Assert.True(item.GetProperty("ok").GetBoolean()));

        var noMod = Official(path);
        Assert.Equal(noMod.Stars, items[0].GetProperty("starRating").GetDouble());
        Assert.Equal(noMod.MaxCombo, items[0].GetProperty("maxCombo").GetInt32());
        Assert.Equal(SyntheticBeatmaps.JumpsMaxCombo(), noMod.MaxCombo);
        Assert.Equal(Official(path, new OsuModDoubleTime()).Stars, items[1].GetProperty("starRating").GetDouble());
        Assert.Equal(
            Official(path, new OsuModHardRock(), new OsuModDoubleTime { SpeedChange = { Value = 1.2 } }).Stars,
            items[2].GetProperty("starRating").GetDouble());
        Assert.True(items[1].GetProperty("starRating").GetDouble() > items[2].GetProperty("starRating").GetDouble() * 0.9);
        Assert.True(items[1].GetProperty("starRating").GetDouble() > items[0].GetProperty("starRating").GetDouble());
        Assert.False(items[0].TryGetProperty("error", out _));
    }

    [Fact]
    public void FailsSingleItemsOfABatch()
    {
        var good = Write("good.osu", SyntheticBeatmaps.Jumps(groups: 3));
        var taiko = Write("taiko.osu", SyntheticBeatmaps.Jumps(groups: 3, mode: 1));
        var empty = Write("empty.osu", SyntheticBeatmaps.Empty());
        var garbage = Write("garbage.osu", "this is not a beatmap");
        var items = Result("pp.stars", new
        {
            beatmaps = new object[]
            {
                new { path = folder.File("missing.osu"), mods = NoMods },
                new { path = taiko, mods = NoMods },
                new { path = empty, mods = NoMods },
                new { path = garbage, mods = NoMods },
                new { path = good, mods = new object[] { new { acronym = "ZZ" } } },
                new { path = good, mods = NoMods },
            },
        }).GetProperty("results").EnumerateArray().ToArray();
        string[] codes = [.. items.Take(5).Select(item =>
        {
            Assert.False(item.GetProperty("ok").GetBoolean());
            Assert.False(item.TryGetProperty("starRating", out _));
            return item.GetProperty("error").GetProperty("code").GetString()!;
        })];
        Assert.Equal(
            [HelperErrorCode.NotFound, HelperErrorCode.InvalidBeatmap, HelperErrorCode.InvalidBeatmap, HelperErrorCode.InvalidBeatmap, HelperErrorCode.BadRequest],
            codes);
        Assert.True(items[5].GetProperty("ok").GetBoolean());
    }

    [Fact]
    public void FailsAnItemThatTakesLongerThanOneMayTake()
    {
        var context = new RequestContext(1, new HelperState(), new MessageWriter(Stream.Null), CancellationToken.None);
        var limit = PpBatch.ItemTimeLimit;
        PpBatch.ItemTimeLimit = TimeSpan.FromMilliseconds(1);
        try
        {
            var results = PpBatch.Run<string, string>(
                ["jumps"],
                context,
                "stars",
                (_, token) =>
                {
                    token.WaitHandle.WaitOne(TimeSpan.FromSeconds(30));
                    token.ThrowIfCancellationRequested();
                    return "computed";
                },
                error => error.Code);
            Assert.Equal(new[] { HelperErrorCode.TimeLimit }, results);
        }
        finally
        {
            PpBatch.ItemTimeLimit = limit;
        }
    }

    [Fact]
    public void FailsAnItemThereIsNotEnoughMemoryForWithoutFailingTheOthers()
    {
        var context = new RequestContext(1, new HelperState(), new MessageWriter(Stream.Null), CancellationToken.None);
        var results = PpBatch.Run<int, string>(
            [1, 2, 3],
            context,
            "stars",
            (item, _) => item == 2 ? throw new OutOfMemoryException() : "computed",
            error => error.Code);
        Assert.Equal(new[] { "computed", HelperErrorCode.OutOfMemory, "computed" }, results);
    }

    [Fact]
    public void ReportsBatchProgressAndGivesTheSameValuesOnEveryThread()
    {
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps(groups: 6));
        var id = nextId++;
        host.Send(id, "pp.stars", new { beatmaps = Enumerable.Repeat(new { path, mods = NoMods }, 24).ToArray() });
        var progress = new List<(long Done, long Total)>();
        JsonElement response;
        for (;;)
        {
            var message = host.Receive();
            if (!message.TryGetProperty("method", out _))
            {
                response = message;
                break;
            }
            var parameters = message.GetProperty("params");
            Assert.Equal(id, parameters.GetProperty("requestId").GetInt64());
            Assert.Equal("stars", parameters.GetProperty("phase").GetString());
            progress.Add((parameters.GetProperty("done").GetInt64(), parameters.GetProperty("total").GetInt64()));
        }
        Assert.Equal((0, 24), progress[0]);
        Assert.Equal((24, 24), progress[^1]);
        Assert.Equal(progress.Select(p => p.Done).Order(), progress.Select(p => p.Done));
        var stars = response.GetProperty("result").GetProperty("results").EnumerateArray()
            .Select(item => item.GetProperty("starRating").GetDouble()).Distinct().ToArray();
        Assert.Single(stars);
    }

    [Fact]
    public void ComputesTheDifficultyGraphs()
    {
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps());
        var noMod = Result("pp.difficulty", new { path, mods = NoMods });
        var objects = SyntheticBeatmaps.JumpsObjects();
        Assert.Equal(Official(path).Stars, noMod.GetProperty("starRating").GetDouble());
        Assert.Equal(SyntheticBeatmaps.JumpsMaxCombo(), noMod.GetProperty("maxCombo").GetInt32());
        Assert.True(noMod.GetProperty("ssPp").GetDouble() > 0);

        var timed = noMod.GetProperty("timedStars").EnumerateArray().ToArray();
        Assert.Equal(objects, timed.Length);
        Assert.Equal(1000, timed[0].GetProperty("time").GetDouble());
        Assert.Equal(timed.Select(t => t.GetProperty("time").GetDouble()).Order(), timed.Select(t => t.GetProperty("time").GetDouble()));
        Assert.Equal(noMod.GetProperty("starRating").GetDouble(), timed[^1].GetProperty("value").GetDouble(), 6);

        var strains = noMod.GetProperty("strains");
        Assert.Equal(400, strains.GetProperty("sectionMs").GetDouble());
        Assert.Equal(800, strains.GetProperty("startTime").GetDouble());
        var skills = strains.GetProperty("skills").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.EnumerateArray().Select(v => v.GetDouble()).ToArray());
        Assert.Equal(["aim", "aimNoSliders", "reading", "speed"], skills.Keys.Order(StringComparer.Ordinal));
        Assert.Single(skills.Values.Select(v => v.Length).Distinct());
        Assert.True(skills["aim"].Max() > 0);

        var fast = Result("pp.difficulty", new { path, mods = new object[] { new { acronym = "DT" }, new { acronym = "FL" } } });
        Assert.Equal(600, fast.GetProperty("strains").GetProperty("sectionMs").GetDouble());
        Assert.True(fast.GetProperty("strains").GetProperty("skills").TryGetProperty("flashlight", out _));
        // Times stay in beatmap time under DT.
        Assert.Equal(1000, fast.GetProperty("timedStars")[0].GetProperty("time").GetDouble());
        Assert.True(fast.GetProperty("ssPp").GetDouble() > noMod.GetProperty("ssPp").GetDouble());
    }

    [Fact]
    public void ReadsOldFormatsLikeOsusDifficultyCalculationButReportsGameplayTimes()
    {
        var current = SyntheticBeatmaps.Jumps();
        var currentPath = Write("jumps-v14.osu", current);
        var oldPath = Write("jumps-v4.osu", current.Replace("osu file format v14", "osu file format v4", StringComparison.Ordinal));
        var old = Result("pp.difficulty", new { path = oldPath, mods = NoMods });
        var now = Result("pp.difficulty", new { path = currentPath, mods = NoMods });
        // The star rating is computed without the 24 ms osu! adds to such files for gameplay.
        Assert.Equal(Official(oldPath).Stars, old.GetProperty("starRating").GetDouble());
        Assert.Equal(Official(oldPath).Stars, Result("pp.stars", new { beatmaps = new[] { new { path = oldPath, mods = NoMods } } })
            .GetProperty("results")[0].GetProperty("starRating").GetDouble());
        // The times are on the gameplay timeline, where the player shows them: 24 ms later.
        double[] Times(JsonElement result) => [.. result.GetProperty("timedStars").EnumerateArray().Select(t => t.GetProperty("time").GetDouble())];
        Assert.Equal(Times(now).Select(time => time + 24), Times(old));
        Assert.Equal(now.GetProperty("strains").GetProperty("startTime").GetDouble() + 24, old.GetProperty("strains").GetProperty("startTime").GetDouble());
    }

    [Fact]
    public void RejectsBadRequests()
    {
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps(groups: 2));
        Assert.Equal(HelperErrorCode.NotFound, ErrorCode(Call("pp.difficulty", new { path = folder.File("none.osu"), mods = NoMods })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.difficulty", new { path = "relative.osu", mods = NoMods })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.difficulty", new { path, mods = new object[] { new { acronym = "XX" } } })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.difficulty", new { path, mods = "DT" })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.stars", new { beatmaps = new object[] { new { path } } })));
        var statistics = Statistics(great: 1);
        object Snapshot(double time, int objects) => new { time, objects, maxCombo = 1, statistics };
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.play", new { path, mods = NoMods, snapshots = new[] { Snapshot(1000, 0) } })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.play", new { path, mods = NoMods, snapshots = new[] { Snapshot(1000, 99) } })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.play", new { path, mods = NoMods, snapshots = new[] { Snapshot(2000, 1), Snapshot(1000, 2) } })));
        Assert.Equal(HelperErrorCode.BadRequest, ErrorCode(Call("pp.scores", new
        {
            scores = new[] { new { path, mods = NoMods, maxCombo = 1, statistics = Statistics(great: -1) } },
        })));
        Assert.Equal(HelperErrorCode.InvalidBeatmap, ErrorCode(Call("pp.play", new { path = Write("empty.osu", SyntheticBeatmaps.Empty()), mods = NoMods, snapshots = Array.Empty<object>() })));
    }

    [Fact]
    public void ComputesThePpOfFinishedPlays()
    {
        const int groups = 12;
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps(groups));
        var objects = SyntheticBeatmaps.JumpsObjects(groups);
        var maxCombo = SyntheticBeatmaps.JumpsMaxCombo(groups);
        var difficulty = Result("pp.difficulty", new { path, mods = NoMods });
        // What lazer counts for a play that hits everything: a Great for each circle, slider head
        // and spinner, 3 large ticks (2 ticks and the repeat) and a tail per slider.
        var perfect = Statistics(great: objects, largeTickHit: 3 * groups, sliderTailHit: groups);
        var stable = new object[] { new { acronym = "CL" } };
        var items = Result("pp.scores", new
        {
            scores = new object[]
            {
                new { path, mods = NoMods, maxCombo, statistics = perfect },
                new { path, mods = NoMods, maxCombo = maxCombo / 2, statistics = Statistics(great: objects - 1, miss: 1, largeTickHit: 3 * groups, sliderTailHit: groups) },
                new { path, mods = stable, maxCombo, statistics = Statistics(great: objects), legacyTotalScore = 1_000_000L },
                new { path, mods = stable, maxCombo = maxCombo - 10, statistics = Statistics(great: objects - 4, ok: 3, meh: 1), legacyTotalScore = 400_000L },
            },
        }).GetProperty("results").EnumerateArray().Select(item => item.GetProperty("pp").GetDouble()).ToArray();
        Assert.Equal(difficulty.GetProperty("ssPp").GetDouble(), items[0], 6);
        Assert.True(items[1] < items[0]);
        Assert.True(items[2] > 0);
        Assert.True(items[3] < items[2]);
    }

    [Fact]
    public void ComputesThePpOfAPlayOverTime()
    {
        const int groups = 6;
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps(groups));
        var objects = SyntheticBeatmaps.JumpsObjects(groups);
        var difficulty = Result("pp.difficulty", new { path, mods = NoMods });
        var timedStars = difficulty.GetProperty("timedStars").EnumerateArray().ToArray();

        // A perfect play, one snapshot per object: a circle adds a Great, a slider a Great (its
        // head), 3 large ticks (2 ticks and the repeat) and a tail, the spinner a Great.
        var snapshots = new List<object>();
        int great = 0, ticks = 0, tails = 0, combo = 0;
        for (var i = 0; i < objects; i++)
        {
            var slider = i % 4 == 3 && i < objects - 1;
            great++;
            ticks += slider ? 3 : 0;
            tails += slider ? 1 : 0;
            combo += slider ? 5 : 1;
            snapshots.Add(new
            {
                time = timedStars[i].GetProperty("time").GetDouble(),
                objects = i + 1,
                maxCombo = combo,
                statistics = Statistics(great: great, largeTickHit: ticks, sliderTailHit: tails),
            });
        }
        var play = Result("pp.play", new { path, mods = NoMods, snapshots });
        var points = play.GetProperty("points").EnumerateArray().ToArray();
        Assert.Equal(objects, points.Length);
        for (var i = 0; i < objects; i++)
        {
            Assert.Equal(timedStars[i].GetProperty("time").GetDouble(), points[i].GetProperty("time").GetDouble());
            Assert.Equal(timedStars[i].GetProperty("value").GetDouble(), points[i].GetProperty("starRating").GetDouble(), 9);
        }
        var ssPp = difficulty.GetProperty("ssPp").GetDouble();
        Assert.Equal(ssPp, play.GetProperty("finalPp").GetDouble(), 6);
        Assert.Equal(ssPp, play.GetProperty("fcPp").GetDouble(), 6);
        Assert.Equal(ssPp, play.GetProperty("ssPp").GetDouble(), 6);
        Assert.Equal(points[^1].GetProperty("pp").GetDouble(), play.GetProperty("finalPp").GetDouble());

        // A failed play ending after 9 objects (two groups and a circle) with a miss: its final pp
        // is against the timed difficulty there; its FC pp turns the miss into a 300 against it.
        var failed = Result("pp.play", new
        {
            path,
            mods = NoMods,
            snapshots = new[]
            {
                new { time = 1000.0, objects = 1, maxCombo = 1, statistics = Statistics(great: 1) },
                new { time = 3000.0, objects = 9, maxCombo = 6, statistics = Statistics(great: 8, miss: 1, largeTickHit: 6, sliderTailHit: 2) },
            },
        });
        var cutPerfect = JsonSerializer.Deserialize<JsonElement>(JsonSerializer.Serialize(snapshots[8]));
        var cutSs = Result("pp.play", new { path, mods = NoMods, snapshots = new[] { cutPerfect } }).GetProperty("finalPp").GetDouble();
        Assert.True(failed.GetProperty("finalPp").GetDouble() < failed.GetProperty("fcPp").GetDouble());
        Assert.Equal(cutSs, failed.GetProperty("fcPp").GetDouble(), 6);
        Assert.True(cutSs < ssPp);
        Assert.Equal(ssPp, failed.GetProperty("ssPp").GetDouble(), 6);

        var empty = Result("pp.play", new { path, mods = NoMods, snapshots = Array.Empty<object>() });
        Assert.Empty(empty.GetProperty("points").EnumerateArray());
        Assert.Equal(0, empty.GetProperty("finalPp").GetDouble());
        Assert.Equal(0, empty.GetProperty("fcPp").GetDouble());
    }

    private enum Hit
    {
        Great,
        Ok,
        Miss,
    }

    /// <summary>
    /// The snapshots of a play of the Jumps beatmap that judges the objects in order, each as
    /// <paramref name="hitAt"/> says (misses only on circles): a circle adds one judgement; a
    /// slider also 3 large ticks and a tail, all hit except that one tick of the sliders
    /// <paramref name="tickMissedAt"/> picks is missed. Only the first <paramref name="count"/>
    /// objects are judged (a play that failed there).
    /// </summary>
    private static List<object> JumpsSnapshots(
        JsonElement[] timedStars, int count, Func<int, Hit> hitAt, long? legacyTotalScore = null, Func<int, bool>? tickMissedAt = null,
        bool classicTails = false)
    {
        var snapshots = new List<object>();
        int great = 0, ok = 0, miss = 0, ticks = 0, tickMisses = 0, tails = 0, combo = 0, best = 0;
        for (var i = 0; i < count; i++)
        {
            var slider = i % 4 == 3 && i < timedStars.Length - 1;
            var hit = hitAt(i);
            Assert.True(hit == Hit.Great || !slider, "only circles can be missed or 100s here");
            var tickMissed = slider && tickMissedAt?.Invoke(i) == true;
            great += hit == Hit.Great ? 1 : 0;
            ok += hit == Hit.Ok ? 1 : 0;
            miss += hit == Hit.Miss ? 1 : 0;
            ticks += slider ? (tickMissed ? 2 : 3) : 0;
            tickMisses += tickMissed ? 1 : 0;
            tails += slider ? 1 : 0;
            combo = hit == Hit.Miss || tickMissed ? 0 : combo + (slider ? 5 : 1);
            best = Math.Max(best, combo);
            snapshots.Add(new
            {
                time = timedStars[i].GetProperty("time").GetDouble(),
                objects = i + 1,
                maxCombo = best,
                statistics = Statistics(great: great, ok: ok, miss: miss, largeTickHit: ticks, largeTickMiss: tickMisses,
                    smallTickHit: classicTails ? tails : 0, sliderTailHit: classicTails ? 0 : tails),
                legacyTotalScore,
            });
        }
        return snapshots;
    }

    private static double[] FcNow(JsonElement play) =>
        [.. play.GetProperty("points").EnumerateArray().Select(point => point.GetProperty("fcPp").GetDouble())];

    /// <summary>The Jumps beatmap with what the FC pp tests compare against.</summary>
    private sealed class JumpsPlays
    {
        private readonly PpTests tests;
        private readonly string path;

        public JumpsPlays(PpTests tests)
        {
            this.tests = tests;
            path = tests.Write("jumps.osu", SyntheticBeatmaps.Jumps(Groups));
            var difficulty = tests.Result("pp.difficulty", new { path, mods = NoMods });
            TimedStars = [.. difficulty.GetProperty("timedStars").EnumerateArray()];
            SsPp = difficulty.GetProperty("ssPp").GetDouble();
        }

        public const int Groups = 6;
        public static int Objects => SyntheticBeatmaps.JumpsObjects(Groups);
        public JsonElement[] TimedStars { get; }
        public double SsPp { get; }

        public JsonElement Play(IEnumerable<object> snapshots, object[]? mods = null) =>
            tests.Result("pp.play", new { path, mods = mods ?? NoMods, snapshots });
    }

    [Fact]
    public void GivesAPerfectPlayTheSsPpAtEveryPoint()
    {
        // The part not yet judged counts as perfect: without it the unjudged slider ticks and
        // tails would pull the value down in the first points.
        var jumps = new JumpsPlays(this);
        var perfect = jumps.Play(JumpsSnapshots(jumps.TimedStars, JumpsPlays.Objects, _ => Hit.Great));
        Assert.Equal(JumpsPlays.Objects, FcNow(perfect).Length);
        Assert.All(FcNow(perfect), value => Assert.Equal(jumps.SsPp, value, 6));
    }

    [Fact]
    public void DoesNotLowerTheFullComboPpForMissesAndMissedTicks()
    {
        // A miss is a 300 and a missed tick a hit in the FC pp, and the combo it breaks does not
        // matter: the whole beatmap's maximum combo is given.
        var jumps = new JumpsPlays(this);
        var missed = jumps.Play(JumpsSnapshots(
            jumps.TimedStars, JumpsPlays.Objects, i => i == 2 || i == 9 ? Hit.Miss : Hit.Great, tickMissedAt: i => i == 7 || i == 15));
        Assert.All(FcNow(missed), value => Assert.Equal(jumps.SsPp, value, 6));
        Assert.True(missed.GetProperty("finalPp").GetDouble() < jumps.SsPp);
    }

    [Fact]
    public void LowersTheFullComboPpOnlyForHundredsAndFiftiesAndNeverRaisesIt()
    {
        var jumps = new JumpsPlays(this);
        var oks = new HashSet<int> { 4, 9, 14 };
        var values = FcNow(jumps.Play(JumpsSnapshots(jumps.TimedStars, JumpsPlays.Objects, i => oks.Contains(i) ? Hit.Ok : Hit.Great)));
        Assert.Equal(jumps.SsPp, values[3], 6);
        Assert.True(values[4] < values[3]);
        Assert.Equal(values[4], values[8], 9);
        Assert.True(values[9] < values[8]);
        Assert.True(values[14] < values[13]);
        Assert.Equal(values[14], values[^1], 9);
        for (var i = 1; i < values.Length; i++)
            Assert.True(values[i] <= values[i - 1] + 1e-9, $"rises at {i}");
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void EndsAFinishedPlayAtItsFullComboPp(bool stable)
    {
        // With every object judged the last value is the play's FC pp, however the accuracy is
        // counted (a stable play has a total score and counts its 300s, 100s and 50s alone).
        var jumps = new JumpsPlays(this);
        var snapshots = JumpsSnapshots(
            jumps.TimedStars, JumpsPlays.Objects, i => i % 5 == 4 && i % 4 != 3 ? Hit.Ok : i == 2 ? Hit.Miss : Hit.Great,
            stable ? 400_000L : null, tickMissedAt: i => i == 11);
        var play = jumps.Play(snapshots, stable ? new object[] { new { acronym = "CL" } } : NoMods);
        Assert.Equal(play.GetProperty("fcPp").GetDouble(), FcNow(play)[^1], 9);
        Assert.True(FcNow(play)[^1] < play.GetProperty("ssPp").GetDouble());
    }

    [Fact]
    public void ProjectsAFailedPlayOverTheWholeBeatmap()
    {
        // A play that failed after 9 objects: the FC pp of its last point is still the whole
        // beatmap's (the SS pp when only 300s were hit), while its `fcPp` is the timed one's.
        var jumps = new JumpsPlays(this);
        var failed = jumps.Play(JumpsSnapshots(jumps.TimedStars, 9, _ => Hit.Great));
        Assert.Equal(jumps.SsPp, FcNow(failed)[^1], 6);
        Assert.True(failed.GetProperty("fcPp").GetDouble() < jumps.SsPp);
        var failedWithOk = jumps.Play(JumpsSnapshots(jumps.TimedStars, 9, i => i == 8 ? Hit.Ok : Hit.Great));
        Assert.True(FcNow(failedWithOk)[^1] < jumps.SsPp);
        Assert.True(FcNow(failedWithOk)[^1] > failedWithOk.GetProperty("finalPp").GetDouble());
    }

    [Fact]
    public void DoesNotCountASliderTwiceWhenItsHeadIsJudgedBeforeItsObject()
    {
        // lazer counts a slider's head and ticks when they happen and the slider itself at its
        // end, so after 3 objects the statistics can already hold the 4th object's head (a 300)
        // and a tick: still a perfect play, still the SS pp (an object count would take the
        // slider's head and tick as unjudged once more and project one 300 and one tick too many).
        var jumps = new JumpsPlays(this);
        var snapshots = JumpsSnapshots(jumps.TimedStars, 3, _ => Hit.Great);
        snapshots.Add(new
        {
            time = jumps.TimedStars[3].GetProperty("time").GetDouble(),
            objects = 3,
            maxCombo = 5,
            statistics = Statistics(great: 4, largeTickHit: 1),
        });
        var values = FcNow(jumps.Play(snapshots));
        Assert.Equal(4, values.Length);
        Assert.All(values, value => Assert.Equal(jumps.SsPp, value, 9));
    }

    [Fact]
    public void ProjectsTheSmallTicksOfAClassicPlayLikeTheOtherTicks()
    {
        // Classic judges a slider's tail as a small tick; a lazer play counts those in its
        // accuracy, so the ones not yet judged must count as hits for a perfect play to be an SS.
        var jumps = new JumpsPlays(this);
        var play = jumps.Play(JumpsSnapshots(jumps.TimedStars, JumpsPlays.Objects, _ => Hit.Great, classicTails: true), [new { acronym = "CL" }]);
        var ssPp = play.GetProperty("ssPp").GetDouble();
        Assert.All(FcNow(play), value => Assert.Equal(ssPp, value, 6));
    }

    [Fact]
    public void ProjectsTheStatisticsToTheMaximumOfTheWholeBeatmap()
    {
        var whole = new Dictionary<HitResult, int>
        {
            [HitResult.Great] = 10,
            [HitResult.LargeTickHit] = 6,
            [HitResult.SmallTickHit] = 3,
            [HitResult.SliderTailHit] = 2,
        };
        var statistics = Counts(great: 4, ok: 1, meh: 1, miss: 1, largeTickHit: 1, largeTickMiss: 1, smallTickHit: 1, smallTickMiss: 1, sliderTailHit: 1);
        var projected = PlayScorer.ProjectedFullCombo(statistics, whole);
        // The 100 and the 50 stay; the miss and what is not judged yet are 300s.
        Assert.Equal(1, projected.Ok);
        Assert.Equal(1, projected.Meh);
        Assert.Equal(0, projected.Miss);
        Assert.Equal(whole[HitResult.Great], projected.Great + projected.Ok + projected.Meh);
        Assert.Equal(6, projected.LargeTickHit);
        Assert.Equal(0, projected.LargeTickMiss);
        Assert.Equal(3, projected.SmallTickHit);
        Assert.Equal(0, projected.SmallTickMiss);
        Assert.Equal(2, projected.SliderTailHit);

        // Statistics that already hold more than the maximum (a head judged ahead of its object
        // in a map the maximum counts differently) are never topped up below zero.
        var over = PlayScorer.ProjectedFullCombo(Counts(great: 12, largeTickHit: 7), whole);
        Assert.Equal(12, over.Great);
        Assert.Equal(7, over.LargeTickHit);
    }

    private static ScoreStatisticsParams Counts(int great = 0, int ok = 0, int meh = 0, int miss = 0, int largeTickHit = 0,
        int largeTickMiss = 0, int smallTickHit = 0, int smallTickMiss = 0, int sliderTailHit = 0) =>
        new()
        {
            Great = great, Ok = ok, Meh = meh, Miss = miss, LargeTickHit = largeTickHit, LargeTickMiss = largeTickMiss,
            SmallTickHit = smallTickHit, SmallTickMiss = smallTickMiss, SliderTailHit = sliderTailHit,
        };

    [Fact]
    public void ComputesTheAccuracyAgainstTheMaximumStatisticsOfTheReplay()
    {
        const int groups = 12;
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps(groups));
        var objects = SyntheticBeatmaps.JumpsObjects(groups);
        var maxCombo = SyntheticBeatmaps.JumpsMaxCombo(groups);
        // A ScoreV2 play judges no slider tails: lazer stores them as ignore_hit, which does not
        // count toward the accuracy, in its statistics and in its maximum statistics alike.
        var statistics = Statistics(great: objects - 3, ok: 3, largeTickHit: 3 * groups);
        double Pp(object? maximumStatistics) => Result("pp.scores", new
        {
            scores = new[] { new { path, mods = NoMods, maxCombo, statistics, maximumStatistics } },
        }).GetProperty("results")[0].GetProperty("pp").GetDouble();
        var beatmapMaximum = Statistics(great: objects, largeTickHit: 3 * groups, sliderTailHit: groups);
        var storedMaximum = Statistics(great: objects, largeTickHit: 3 * groups);
        // Against the beatmap's maximum the unjudged tails would count as missed.
        Assert.Equal(Pp(null), Pp(beatmapMaximum), 9);
        Assert.True(Pp(storedMaximum) > Pp(null));
    }

    [Fact]
    public void UsesTheTotalScoreOfStablePlaysToEstimateSliderBreaks()
    {
        const int groups = 12;
        var path = Write("jumps.osu", SyntheticBeatmaps.Jumps(groups));
        var objects = SyntheticBeatmaps.JumpsObjects(groups);
        var maxCombo = SyntheticBeatmaps.JumpsMaxCombo(groups);
        var mods = new object[] { new { acronym = "CL" } };
        // Slider breaks are only estimated among imperfect hits (a stable score with only 300s and
        // no misses cannot have broken combo on a slider), hence the 100s.
        double Pp(long? legacyTotalScore) => Result("pp.scores", new
        {
            scores = new[] { new { path, mods, maxCombo = maxCombo - 20, statistics = Statistics(great: objects - 6, ok: 6), legacyTotalScore } },
        }).GetProperty("results")[0].GetProperty("pp").GetDouble();
        // The same counts and combo with a lower total score mean more slider breaks (this short
        // beatmap is worth some tens of thousands of points).
        Assert.True(Pp(2_000) < Pp(1_000_000));
        Assert.NotEqual(Pp(null), Pp(2_000));
    }

    [Fact]
    public void ComputesAChangedFileAgain()
    {
        var path = Write("changing.osu", SyntheticBeatmaps.Jumps(groups: 4));
        var first = Result("pp.difficulty", new { path, mods = NoMods });
        Assert.Equal(first.GetProperty("starRating").GetDouble(), Result("pp.difficulty", new { path, mods = NoMods }).GetProperty("starRating").GetDouble());
        File.WriteAllText(path, SyntheticBeatmaps.Jumps(groups: 8));
        File.SetLastWriteTimeUtc(path, DateTime.UtcNow.AddMinutes(1));
        var changed = Result("pp.difficulty", new { path, mods = NoMods });
        Assert.Equal(SyntheticBeatmaps.JumpsObjects(8), changed.GetProperty("timedStars").GetArrayLength());
        var other = Result("pp.difficulty", new { path, mods = new object[] { new { acronym = "HR" } } });
        Assert.NotEqual(changed.GetProperty("starRating").GetDouble(), other.GetProperty("starRating").GetDouble());
    }
}
