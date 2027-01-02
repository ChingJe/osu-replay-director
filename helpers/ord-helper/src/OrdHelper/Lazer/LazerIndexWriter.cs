using System.Diagnostics;
using System.Text.Encodings.Web;
using System.Text.Json;
using OrdHelper.Methods;
using OrdHelper.Protocol;
using Realms;
using Realms.Exceptions;
using static OrdHelper.Lazer.RealmValues;

namespace OrdHelper.Lazer;

/// <summary>
/// Writes the index of a copy of osu!lazer's database: newline-delimited JSON, a header line
/// and then one line per beatmap set, skin and score, in that order. Everything is written,
/// including deleted and protected entries; the reader decides what to list. The shapes are
/// fixed by the protocol and mirrored in packages/server/src/helper/protocol.ts.
/// </summary>
internal static class LazerIndexWriter
{
    /// <summary>The format of the index, in its header line.</summary>
    public const int Format = 2;

    private static readonly JsonWriterOptions WriterOptions = new()
    {
        // The reader is a JSON parser, never HTML: titles and file names are written as is.
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>How often progress is reported, at most.</summary>
    private static readonly TimeSpan ProgressInterval = TimeSpan.FromMilliseconds(100);

    public delegate void ProgressCallback(long done, long total, string phase);

    /// <summary>
    /// Reads the database at <paramref name="realmPath"/> and writes its index to
    /// <paramref name="outPath"/>: first to a temporary file next to it, which is then renamed,
    /// so the index is either complete or untouched.
    /// </summary>
    public static ReadIndexResult Write(
        string realmPath,
        string outPath,
        ProgressCallback progress,
        CancellationToken cancellation)
    {
        var stopwatch = Stopwatch.StartNew();
        var (realm, upgraded) = LazerRealm.Open(realmPath);
        try
        {
            using (realm)
                return Write(realm, upgraded, outPath, progress, stopwatch, cancellation);
        }
        finally
        {
            if (upgraded)
                LazerRealm.RemoveSideFiles(realmPath);
        }
    }

    private static ReadIndexResult Write(
        Realm realm,
        bool upgraded,
        string outPath,
        ProgressCallback progress,
        Stopwatch stopwatch,
        CancellationToken cancellation)
    {
        var (schema, problems) = SchemaInspector.Inspect(realm.Schema);
        if (problems.Count > 0)
        {
            throw new HelperException(
                HelperErrorCode.RealmSchemaUnsupported,
                $"The database lacks {problems.Count} class(es) or property(ies) the index needs",
                JsonSerializer.SerializeToElement(new SchemaErrorData(problems), ProtocolJson.Default.SchemaErrorData));
        }

        RemoveStaleTempFiles(outPath);
        var tempPath = $"{outPath}.{Environment.ProcessId}.tmp";
        try
        {
            LazerCounts counts;
            using (var stream = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
            {
                var walker = new Walker(realm, stream, progress, cancellation);
                counts = walker.WriteAll(schema);
                // On disk before the rename, so a crash of the system never leaves a renamed but
                // incomplete index.
                stream.Flush(flushToDisk: true);
            }
            File.Move(tempPath, outPath, overwrite: true);
            return new ReadIndexResult(counts, schema, upgraded, stopwatch.ElapsedMilliseconds);
        }
        catch (RealmException error)
        {
            throw new HelperException(HelperErrorCode.RealmOpenFailed, error.Message);
        }
        finally
        {
            File.Delete(tempPath);
        }
    }

    /// <summary>
    /// Removes the temporary files of earlier writes that did not finish (a helper that crashed
    /// or was killed leaves "&lt;index&gt;.&lt;pid&gt;.tmp" behind).
    /// </summary>
    private static void RemoveStaleTempFiles(string outPath)
    {
        var folder = Path.GetDirectoryName(outPath)!;
        foreach (var stale in Directory.EnumerateFiles(folder, $"{Path.GetFileName(outPath)}.*.tmp"))
        {
            try
            {
                File.Delete(stale);
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException)
            {
                // Still open elsewhere; a later write removes it.
            }
        }
    }

    private sealed class Walker(Realm realm, Stream stream, ProgressCallback progress, CancellationToken cancellation)
    {
        private readonly Utf8JsonWriter writer = new(stream, WriterOptions);
        private readonly Stopwatch sinceProgress = Stopwatch.StartNew();
        private readonly bool hasOnlineOffset = SchemaInspector.Has(realm.Schema, "BeatmapSet", "OnlineOffset");
        private long done;
        private long total;
        private int beatmaps;
        private int files;

        public LazerCounts WriteAll(LazerSchemaSummary schema)
        {
            var sets = realm.DynamicApi.All("BeatmapSet");
            var skins = realm.DynamicApi.All("Skin");
            var scores = realm.DynamicApi.All("Score");
            total = sets.Count() + skins.Count() + scores.Count();

            WriteLine(() =>
            {
                writer.WriteString("type", "header");
                writer.WriteNumber("format", Format);
                writer.WriteString("helperVersion", HelloMethod.HelperVersion);
                writer.WritePropertyName("schema");
                JsonSerializer.Serialize(writer, schema, ProtocolJson.Default.LazerSchemaSummary);
            });
            var setCount = Each(sets, "beatmapSets", WriteSet);
            var skinCount = Each(skins, "skins", WriteSkin);
            var scoreCount = Each(scores, "scores", WriteScore);
            progress(done, total, "done");
            return new LazerCounts(setCount, beatmaps, skinCount, scoreCount, files);
        }

        private int Each(IQueryable<IRealmObject> objects, string phase, Action<IRealmObjectBase> write)
        {
            var count = 0;
            progress(done, total, phase);
            foreach (var item in objects)
            {
                cancellation.ThrowIfCancellationRequested();
                WriteLine(() => write(item));
                count++;
                done++;
                if (sinceProgress.Elapsed >= ProgressInterval)
                {
                    progress(done, total, phase);
                    sinceProgress.Restart();
                }
            }
            return count;
        }

        private void WriteSet(IRealmObjectBase set)
        {
            writer.WriteString("type", "set");
            writer.WriteString("id", Guid(set, "ID"));
            writer.WriteNumber("onlineId", Integer(set, "OnlineID", -1));
            writer.WriteNumber("dateAdded", Date(set, "DateAdded"));
            writer.WriteBoolean("deletePending", Bool(set, "DeletePending"));
            writer.WriteBoolean("protected", Bool(set, "Protected"));
            writer.WriteNumber("onlineOffsetMs", hasOnlineOffset ? Integer(set, "OnlineOffset", 0) : 0);
            var setFiles = WriteFiles(set);
            var nameByHash = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (name, hash) in setFiles)
                nameByHash.TryAdd(hash, name);
            writer.WriteStartArray("beatmaps");
            foreach (var beatmap in List(set, "Beatmaps"))
            {
                WriteBeatmap(beatmap, nameByHash);
                beatmaps++;
            }
            writer.WriteEndArray();
        }

        private void WriteBeatmap(IRealmObjectBase beatmap, Dictionary<string, string> nameByHash)
        {
            var metadata = Object(beatmap, "Metadata");
            var author = metadata is null ? null : Object(metadata, "Author");
            var difficulty = Object(beatmap, "Difficulty");
            var sha256 = String(beatmap, "Hash") ?? "";

            writer.WriteStartObject();
            writer.WriteString("id", Guid(beatmap, "ID"));
            writer.WriteString("ruleset", RulesetName(beatmap));
            writer.WriteString("difficultyName", String(beatmap, "DifficultyName") ?? "");
            writer.WriteString("md5", String(beatmap, "MD5Hash") ?? "");
            writer.WriteString("sha256", sha256);
            if (nameByHash.TryGetValue(sha256, out var osuFile))
                writer.WriteString("osuFile", osuFile);
            else
                writer.WriteNull("osuFile");
            writer.WriteString("title", MetadataString(metadata, "Title"));
            writer.WriteString("titleUnicode", MetadataString(metadata, "TitleUnicode"));
            writer.WriteString("artist", MetadataString(metadata, "Artist"));
            writer.WriteString("artistUnicode", MetadataString(metadata, "ArtistUnicode"));
            writer.WriteString("creator", author is null ? "" : String(author, "Username") ?? "");
            writer.WriteString("audioFile", MetadataString(metadata, "AudioFile"));
            writer.WriteString("backgroundFile", MetadataString(metadata, "BackgroundFile"));
            writer.WriteNumber("previewTime", metadata is null ? -1 : Integer(metadata, "PreviewTime", -1));
            // lazer's defaults for a beatmap without difficulty settings.
            writer.WriteNumber("cs", difficulty is null ? 5 : Number(difficulty, "CircleSize", 5));
            writer.WriteNumber("ar", difficulty is null ? 5 : Number(difficulty, "ApproachRate", 5));
            writer.WriteNumber("od", difficulty is null ? 5 : Number(difficulty, "OverallDifficulty", 5));
            writer.WriteNumber("hp", difficulty is null ? 5 : Number(difficulty, "DrainRate", 5));
            writer.WriteNumber("lengthMs", Number(beatmap, "Length", 0));
            writer.WriteNumber("bpm", Number(beatmap, "BPM", 0));
            writer.WriteNumber("objectCount", Integer(beatmap, "TotalObjectCount", 0));
            writer.WriteNumber("starRating", Number(beatmap, "StarRating", -1));
            writer.WriteBoolean("hidden", Bool(beatmap, "Hidden"));
            writer.WriteEndObject();
        }

        private void WriteSkin(IRealmObjectBase skin)
        {
            writer.WriteString("type", "skin");
            writer.WriteString("id", Guid(skin, "ID"));
            writer.WriteString("name", String(skin, "Name") ?? "");
            writer.WriteString("creator", String(skin, "Creator") ?? "");
            writer.WriteBoolean("protected", Bool(skin, "Protected"));
            writer.WriteString("instantiation", String(skin, "InstantiationInfo") ?? "");
            writer.WriteBoolean("deletePending", Bool(skin, "DeletePending"));
            WriteFiles(skin);
        }

        private void WriteScore(IRealmObjectBase score)
        {
            var beatmap = Object(score, "BeatmapInfo");
            writer.WriteString("type", "score");
            writer.WriteString("id", Guid(score, "ID"));
            WriteStringOrNull("beatmapMd5", beatmap is null ? null : String(beatmap, "MD5Hash"));
            WriteStringOrNull("beatmapHash", String(score, "BeatmapHash"));
            writer.WriteString("ruleset", RulesetName(score));
            writer.WriteBoolean("isLegacy", Bool(score, "IsLegacyScore"));
            writer.WriteBoolean("deletePending", Bool(score, "DeletePending"));
            writer.WriteNumber("date", Date(score, "Date"));
            WriteFiles(score);
        }

        /// <summary>Writes <c>files</c> as [name, sha256] pairs and returns them.</summary>
        private List<(string Name, string Hash)> WriteFiles(IRealmObjectBase owner)
        {
            var pairs = new List<(string, string)>();
            writer.WriteStartArray("files");
            foreach (var usage in List(owner, "Files"))
            {
                var name = String(usage, "Filename");
                var file = Object(usage, "File");
                var hash = file is null ? null : String(file, "Hash");
                if (name is null || hash is null)
                    continue;
                writer.WriteStartArray();
                writer.WriteStringValue(name);
                writer.WriteStringValue(hash);
                writer.WriteEndArray();
                pairs.Add((name, hash));
                files++;
            }
            writer.WriteEndArray();
            return pairs;
        }

        private void WriteStringOrNull(string name, string? value)
        {
            if (value is null)
                writer.WriteNull(name);
            else
                writer.WriteString(name, value);
        }

        private static string RulesetName(IRealmObjectBase owner)
        {
            var ruleset = Object(owner, "Ruleset");
            return ruleset is null ? "" : String(ruleset, "ShortName") ?? "";
        }

        private static string MetadataString(IRealmObjectBase? metadata, string name) =>
            metadata is null ? "" : String(metadata, name) ?? "";

        private void WriteLine(Action body)
        {
            writer.WriteStartObject();
            body();
            writer.WriteEndObject();
            writer.Flush();
            stream.WriteByte((byte)'\n');
            writer.Reset();
        }
    }
}
