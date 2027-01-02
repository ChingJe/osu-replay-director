using System.Security.Cryptography;
using System.Text.Json;
using OrdHelper.Lazer;
using OrdHelper.Protocol;
using Realms;
using Realms.Schema;

namespace OrdHelper.Tests;

public sealed class LazerIndexTests : IDisposable
{
    private readonly TempFolder folder = new();
    private readonly string realmPath;
    private readonly string outPath;

    public LazerIndexTests()
    {
        realmPath = folder.File("snapshot.realm");
        outPath = folder.File("lazer-index.ndjson");
    }

    public void Dispose() => folder.Dispose();

    private ReadIndexResult Write(CancellationToken cancellation = default, List<(long, long, string)>? progress = null) =>
        LazerIndexWriter.Write(realmPath, outPath, (done, total, phase) => progress?.Add((done, total, phase)), cancellation);

    private List<JsonElement> ReadLines() =>
        [.. File.ReadAllLines(outPath).Select(line => JsonDocument.Parse(line).RootElement.Clone())];

    private static JsonElement Find(List<JsonElement> lines, string type, Guid id) =>
        lines.Single(line => line.GetProperty("type").GetString() == type && line.GetProperty("id").GetString() == id.ToString());

    private static List<string[]> Files(JsonElement line) =>
        [.. line.GetProperty("files").EnumerateArray().Select(pair => pair.EnumerateArray().Select(e => e.GetString()!).ToArray())];

    [Fact]
    public void WritesTheHeaderThenSetsSkinsAndScores()
    {
        SyntheticLazerRealm.Create(realmPath);
        var result = Write();
        var lines = ReadLines();

        Assert.Equal(["header", "set", "set", "skin", "skin", "skin", "score", "score", "score", "score"],
            lines.Select(line => line.GetProperty("type").GetString()));
        Assert.Equal(new LazerCounts(BeatmapSets: 2, Beatmaps: 3, Skins: 3, Scores: 4, Files: 6 + 3 + 4), result.Counts);
        Assert.False(result.UpgradedFormat);

        var header = lines[0];
        Assert.Equal(2, header.GetProperty("format").GetInt32());
        Assert.False(string.IsNullOrEmpty(header.GetProperty("helperVersion").GetString()));
        var classes = header.GetProperty("schema").GetProperty("classes");
        Assert.Equal(["Hash"], classes.GetProperty("File").EnumerateArray().Select(e => e.GetString()));
        Assert.Contains("Status", classes.GetProperty("BeatmapSet").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public void ReportsThePropertiesItDoesNotRead()
    {
        SyntheticLazerRealm.Create(realmPath);
        var result = Write();
        Assert.Equal(
            ["Beatmap.BeatmapSet", "Beatmap.LastPlayed", "BeatmapDifficulty.SliderMultiplier", "BeatmapSet.Status", "RealmUser.OnlineID", "Ruleset.OnlineID"],
            result.Schema.UnknownProperties);
    }

    [Fact]
    public void WritesBeatmapSetsWithTheirDifficultiesAndFiles()
    {
        SyntheticLazerRealm.Create(realmPath);
        Write();
        var lines = ReadLines();

        var setA = Find(lines, "set", SyntheticLazerRealm.SetA);
        Assert.Equal(1001, setA.GetProperty("onlineId").GetInt32());
        Assert.Equal(SyntheticLazerRealm.SetADateAdded.ToUnixTimeMilliseconds(), setA.GetProperty("dateAdded").GetInt64());
        Assert.False(setA.GetProperty("deletePending").GetBoolean());
        Assert.False(setA.GetProperty("protected").GetBoolean());
        Assert.Equal(-24, setA.GetProperty("onlineOffsetMs").GetInt32());
        var files = Files(setA);
        Assert.Equal(5, files.Count);
        Assert.Contains(["sb/star.png", SyntheticLazerRealm.Hash("star")], files);

        var beatmaps = setA.GetProperty("beatmaps").EnumerateArray().ToList();
        Assert.Equal(2, beatmaps.Count);
        var normal = beatmaps.Single(b => b.GetProperty("id").GetString() == SyntheticLazerRealm.BeatmapNormal.ToString());
        var expected = new Dictionary<string, object?>
        {
            ["ruleset"] = "osu",
            ["difficultyName"] = "Normal",
            ["md5"] = SyntheticLazerRealm.NormalMd5,
            ["sha256"] = SyntheticLazerRealm.Hash("normal.osu"),
            ["osuFile"] = SyntheticLazerRealm.NormalOsuFile,
            ["title"] = "Title",
            ["titleUnicode"] = "タイトル",
            ["artist"] = "Artist",
            ["artistUnicode"] = "アーティスト",
            ["creator"] = "Mapper",
            ["audioFile"] = "audio.mp3",
            ["backgroundFile"] = "bg.jpg",
            ["previewTime"] = 12345.0,
            ["cs"] = 4.2,
            ["ar"] = 9.0,
            ["od"] = 8.0,
            ["hp"] = 6.0,
            ["lengthMs"] = 123456.5,
            ["bpm"] = 180.0,
            ["objectCount"] = 500.0,
            ["starRating"] = 5.25,
            ["hidden"] = false,
        };
        foreach (var (name, value) in expected)
        {
            var actual = normal.GetProperty(name);
            object? read = actual.ValueKind switch
            {
                JsonValueKind.String => actual.GetString(),
                JsonValueKind.Number => actual.GetDouble(),
                JsonValueKind.False or JsonValueKind.True => actual.GetBoolean(),
                _ => null,
            };
            Assert.True(Equals(value, read), $"{name}: expected {value}, got {read}");
        }
        var taiko = beatmaps.Single(b => b.GetProperty("id").GetString() == SyntheticLazerRealm.BeatmapTaiko.ToString());
        Assert.Equal("taiko", taiko.GetProperty("ruleset").GetString());
        Assert.Equal("Artist - Title (Mapper) [Taiko].osu", taiko.GetProperty("osuFile").GetString());
        Assert.Equal(-1, taiko.GetProperty("starRating").GetDouble());
    }

    [Fact]
    public void FillsInWhatADifficultyLacks()
    {
        SyntheticLazerRealm.Create(realmPath);
        Write();
        var setB = Find(ReadLines(), "set", SyntheticLazerRealm.SetB);
        Assert.True(setB.GetProperty("deletePending").GetBoolean());
        Assert.Equal(-1, setB.GetProperty("onlineId").GetInt32());
        var beatmap = setB.GetProperty("beatmaps")[0];
        Assert.Equal(JsonValueKind.Null, beatmap.GetProperty("osuFile").ValueKind);
        Assert.Equal("", beatmap.GetProperty("difficultyName").GetString());
        Assert.Equal("", beatmap.GetProperty("md5").GetString());
        Assert.Equal("", beatmap.GetProperty("title").GetString());
        Assert.Equal("", beatmap.GetProperty("creator").GetString());
        Assert.Equal(-1, beatmap.GetProperty("previewTime").GetInt32());
        Assert.Equal(5, beatmap.GetProperty("cs").GetDouble());
        Assert.Equal(5, beatmap.GetProperty("hp").GetDouble());
    }

    [Fact]
    public void WritesSkinsIncludingProtectedAndDeletedOnes()
    {
        SyntheticLazerRealm.Create(realmPath);
        Write();
        var lines = ReadLines();

        var builtin = Find(lines, "skin", SyntheticLazerRealm.SkinBuiltin);
        Assert.True(builtin.GetProperty("protected").GetBoolean());
        Assert.Empty(Files(builtin));
        Assert.Equal("osu! \"argon\" (2022)", builtin.GetProperty("name").GetString());

        var user = Find(lines, "skin", SyntheticLazerRealm.SkinUser);
        Assert.Equal("My Skin", user.GetProperty("name").GetString());
        Assert.Equal("Someone", user.GetProperty("creator").GetString());
        Assert.Equal("osu.Game.Skinning.LegacySkin, osu.Game", user.GetProperty("instantiation").GetString());
        Assert.False(user.GetProperty("protected").GetBoolean());
        Assert.Equal([["skin.ini", SyntheticLazerRealm.Hash("[General]")], ["cursor.png", SyntheticLazerRealm.Hash("cursor")]], Files(user));

        Assert.True(Find(lines, "skin", SyntheticLazerRealm.SkinDeleted).GetProperty("deletePending").GetBoolean());
    }

    [Fact]
    public void WritesScoresWithTheirBeatmapAndReplay()
    {
        SyntheticLazerRealm.Create(realmPath);
        Write();
        var lines = ReadLines();

        var legacy = Find(lines, "score", SyntheticLazerRealm.ScoreLegacy);
        Assert.Equal(SyntheticLazerRealm.NormalMd5, legacy.GetProperty("beatmapMd5").GetString());
        Assert.Equal(SyntheticLazerRealm.Hash("normal.osu"), legacy.GetProperty("beatmapHash").GetString());
        Assert.Equal("osu", legacy.GetProperty("ruleset").GetString());
        Assert.True(legacy.GetProperty("isLegacy").GetBoolean());
        Assert.False(legacy.GetProperty("deletePending").GetBoolean());
        Assert.Equal(new DateTimeOffset(2025, 6, 7, 8, 9, 10, TimeSpan.Zero).ToUnixTimeMilliseconds(), legacy.GetProperty("date").GetInt64());
        Assert.Equal($"{SyntheticLazerRealm.NormalMd5}-133700000.osr", Files(legacy).Single()[0]);

        Assert.False(Find(lines, "score", SyntheticLazerRealm.ScoreLazer).GetProperty("isLegacy").GetBoolean());
        var orphan = Find(lines, "score", SyntheticLazerRealm.ScoreNoBeatmap);
        Assert.Equal(JsonValueKind.Null, orphan.GetProperty("beatmapMd5").ValueKind);
        Assert.Equal(JsonValueKind.Null, orphan.GetProperty("beatmapHash").ValueKind);
        Assert.Equal("taiko", Find(lines, "score", SyntheticLazerRealm.ScoreTaiko).GetProperty("ruleset").GetString());
    }

    [Fact]
    public void LeavesTheDatabaseAndItsFolderUnchanged()
    {
        SyntheticLazerRealm.Create(realmPath);
        RemoveAllBut("snapshot.realm");
        var before = SHA256.HashData(File.ReadAllBytes(realmPath));
        var modified = File.GetLastWriteTimeUtc(realmPath);

        Write();

        Assert.Equal(before, SHA256.HashData(File.ReadAllBytes(realmPath)));
        Assert.Equal(modified, File.GetLastWriteTimeUtc(realmPath));
        // No lock, note or management files: the read-only mode does not coordinate.
        Assert.Equal(["lazer-index.ndjson", "snapshot.realm"], folder.Entries());
    }

    [Fact]
    public void ReportsProgressUpToTheTotal()
    {
        SyntheticLazerRealm.Create(realmPath);
        var progress = new List<(long Done, long Total, string Phase)>();
        Write(progress: progress);
        Assert.Contains(progress, p => p.Phase == "beatmapSets");
        Assert.Equal((9L, 9L, "done"), progress[^1]);
        Assert.All(progress, p => Assert.InRange(p.Done, 0, p.Total));
    }

    [Fact]
    public void StopsWhenCancelledAndLeavesNoFile()
    {
        SyntheticLazerRealm.Create(realmPath);
        Assert.ThrowsAny<OperationCanceledException>(() => Write(new CancellationToken(canceled: true)));
        Assert.Equal(["snapshot.realm"], folder.Entries().Where(name => !name.StartsWith("snapshot.realm.", StringComparison.Ordinal)));
    }

    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(double.NegativeInfinity)]
    public void WritesTheFallbackForNumbersJsonCannotHold(double value)
    {
        SyntheticLazerRealm.Create(realmPath);
        // lazer stores an infinite BPM for a beat length of 0; any number may be NaN.
        using (var realm = Realm.GetInstance(new RealmConfiguration(realmPath) { IsDynamic = true, SchemaVersion = SyntheticLazerRealm.SchemaVersion }))
        {
            realm.Write(() =>
            {
                foreach (var beatmap in realm.DynamicApi.All("Beatmap"))
                {
                    beatmap.DynamicApi.Set("BPM", value);
                    beatmap.DynamicApi.Set("StarRating", value);
                    beatmap.DynamicApi.Set("Length", value);
                }
            });
        }
        RemoveAllBut("snapshot.realm");

        var result = Write();

        Assert.Equal(3, result.Counts.Beatmaps);
        var beatmap = Find(ReadLines(), "set", SyntheticLazerRealm.SetA).GetProperty("beatmaps")[0];
        Assert.Equal(0, beatmap.GetProperty("bpm").GetDouble());
        Assert.Equal(0, beatmap.GetProperty("lengthMs").GetDouble());
        Assert.Equal(-1, beatmap.GetProperty("starRating").GetDouble());
    }

    [Fact]
    public void RemovesTheTemporaryFilesOfEarlierWrites()
    {
        SyntheticLazerRealm.Create(realmPath);
        RemoveAllBut("snapshot.realm");
        File.WriteAllText(outPath + ".99999.tmp", "left by a helper that was killed");
        Write();
        Assert.Equal(["lazer-index.ndjson", "snapshot.realm"], folder.Entries());
    }

    private void RemoveAllBut(string keep)
    {
        foreach (var extra in folder.Entries().Where(name => name != keep))
        {
            var full = folder.File(extra);
            if (Directory.Exists(full))
                Directory.Delete(full, recursive: true);
            else
                File.Delete(full);
        }
    }

    [Fact]
    public void ReplacesAnEarlierIndex()
    {
        SyntheticLazerRealm.Create(realmPath);
        File.WriteAllText(outPath, "old");
        Write();
        Assert.StartsWith("{\"type\":\"header\"", File.ReadAllText(outPath), StringComparison.Ordinal);
    }

    [Fact]
    public void RefusesADatabaseWithoutWhatTheIndexNeeds()
    {
        var schema = SyntheticLazerRealm.Schema();
        schema["Beatmap"].Properties.RemoveAll(p => p.Name == "StarRating");
        var date = schema["Score"].Properties.FindIndex(p => p.Name == "Date");
        schema["Score"].Properties[date] = Property.Primitive("Date", RealmValueType.String, isNullable: true);
        schema["BeatmapSet"].Properties.RemoveAll(p => p.Name == "Files");
        schema["Skin"].Properties.RemoveAll(p => p.Name == "Files");
        schema.Remove("Skin");
        SyntheticLazerRealm.Create(realmPath, schema);

        var error = Assert.Throws<HelperException>(() => Write());
        Assert.Equal(HelperErrorCode.RealmSchemaUnsupported, error.Code);
        var missing = error.ErrorData!.Value.GetProperty("missing").EnumerateArray().Select(e => e.GetString()).ToList();
        Assert.Equal(4, missing.Count);
        Assert.Contains("BeatmapSet.Files", missing);
        Assert.Contains("Beatmap.StarRating", missing);
        Assert.Contains("Skin (class)", missing);
        Assert.Contains(missing, m => m!.StartsWith("Score.Date (expected date", StringComparison.Ordinal));
        Assert.False(File.Exists(outPath));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void ReadsADatabaseWithoutAUsableOnlineOffset(bool retyped)
    {
        var schema = SyntheticLazerRealm.Schema();
        schema["BeatmapSet"].Properties.RemoveAll(p => p.Name == "OnlineOffset");
        if (retyped)
            schema["BeatmapSet"].Properties.Add(Property.PrimitiveList("OnlineOffset", RealmValueType.Int));
        SyntheticLazerRealm.Create(realmPath, schema);

        Assert.Equal(2, Write().Counts.BeatmapSets);
        Assert.Equal(0, Find(ReadLines(), "set", SyntheticLazerRealm.SetA).GetProperty("onlineOffsetMs").GetInt32());
    }

    [Fact]
    public void AcceptsOtherNumberWidthsAndNullability()
    {
        var schema = SyntheticLazerRealm.Schema();
        var length = schema["Beatmap"].Properties.FindIndex(p => p.Name == "Length");
        schema["Beatmap"].Properties[length] = Property.Primitive("Length", RealmValueType.Float, isNullable: true);
        var online = schema["BeatmapSet"].Properties.FindIndex(p => p.Name == "OnlineID");
        schema["BeatmapSet"].Properties[online] = Property.Primitive("OnlineID", RealmValueType.Int, isNullable: true);
        SyntheticLazerRealm.Create(realmPath, schema);

        var result = Write();
        Assert.Equal(2, result.Counts.BeatmapSets);
        var setA = Find(ReadLines(), "set", SyntheticLazerRealm.SetA);
        Assert.Equal(1001, setA.GetProperty("onlineId").GetInt32());
        // Length was not written (its type differs from the value the generator sets): the default.
        Assert.Equal(0, setA.GetProperty("beatmaps")[0].GetProperty("lengthMs").GetDouble());
    }

    /// <summary>
    /// Fixtures/format23.realm is the synthetic database written by Realm .NET 11.7.0, whose
    /// file format (23) predates the one this helper reads directly (24). It is made by
    /// tools/Format23Fixture, which runs SyntheticLazerRealm.Create with Realm 11.7.0.
    /// </summary>
    [Fact]
    public void UpgradesACopyInAnOlderFileFormatAndCleansUpAfterwards()
    {
        File.Copy(Path.Combine(AppContext.BaseDirectory, "Fixtures", "format23.realm"), realmPath);
        Assert.Equal(23, RealmFileHeader.Read(realmPath).FileFormat);

        var result = Write();

        Assert.True(result.UpgradedFormat);
        Assert.Equal(new LazerCounts(BeatmapSets: 2, Beatmaps: 3, Skins: 3, Scores: 4, Files: 13), result.Counts);
        Assert.Equal(RealmFileHeader.SupportedFileFormat, RealmFileHeader.Read(realmPath).FileFormat);
        // The lock, coordination and backup files of the read-write open are gone.
        Assert.Equal(["lazer-index.ndjson", "snapshot.realm"], folder.Entries());
    }

    [Fact]
    public void RefusesANewerFileFormat()
    {
        SyntheticLazerRealm.Create(realmPath);
        using (var stream = new FileStream(realmPath, FileMode.Open, FileAccess.ReadWrite))
        {
            stream.Position = 20;
            stream.Write([RealmFileHeader.SupportedFileFormat + 1, RealmFileHeader.SupportedFileFormat + 1]);
        }
        var error = Assert.Throws<HelperException>(() => Write());
        Assert.Equal(HelperErrorCode.RealmFormatNewer, error.Code);
    }

    [Fact]
    public void RefusesAFileThatIsNotADatabase()
    {
        File.WriteAllBytes(realmPath, new byte[4096]);
        Assert.Equal(HelperErrorCode.RealmOpenFailed, Assert.Throws<HelperException>(() => Write()).Code);
        File.WriteAllBytes(realmPath, [1, 2, 3]);
        Assert.Equal(HelperErrorCode.RealmOpenFailed, Assert.Throws<HelperException>(() => Write()).Code);
    }

    [Fact]
    public void RefusesATruncatedCopy()
    {
        SyntheticLazerRealm.Create(realmPath);
        var bytes = File.ReadAllBytes(realmPath);
        File.WriteAllBytes(realmPath, bytes[..(bytes.Length / 3)]);
        var error = Assert.Throws<HelperException>(() => Write());
        Assert.Equal(HelperErrorCode.RealmOpenFailed, error.Code);
    }

    [Fact]
    public void ReportsAMissingFile()
    {
        Assert.Equal(HelperErrorCode.NotFound, Assert.Throws<HelperException>(() => Write()).Code);
    }

    [Fact]
    public void OpensWithAnySchemaVersion()
    {
        // The read-only dynamic open ignores the schema version, so lazer raising it does not matter.
        SyntheticLazerRealm.Create(realmPath);
        using var realm = Realm.GetInstance(new RealmConfiguration(realmPath) { IsDynamic = true, IsReadOnly = true, SchemaVersion = 999 });
        Assert.Equal(2, realm.DynamicApi.All("BeatmapSet").Count());
    }
}
