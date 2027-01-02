using System.Security.Cryptography;
using System.Text;
using Realms;
using Realms.Schema;

namespace OrdHelper.Tests;

/// <summary>
/// Builds a small database shaped like osu!lazer's <c>client.realm</c>: the same persisted class
/// and property names and kinds the helper reads (plus a few it does not), with made-up content.
/// The schema can be edited first, to make databases the helper must refuse.
/// </summary>
internal static class SyntheticLazerRealm
{
    /// <summary>The schema version lazer used when this was written; the helper ignores it.</summary>
    internal const ulong SchemaVersion = 53;

    public static readonly Guid SetA = new("0a7c4c5e-3b1f-4c55-9a51-111111111111");
    public static readonly Guid SetB = new("0b7c4c5e-3b1f-4c55-9a51-222222222222");
    public static readonly Guid BeatmapNormal = new("1a000000-0000-4000-8000-000000000001");
    public static readonly Guid BeatmapTaiko = new("1a000000-0000-4000-8000-000000000002");
    public static readonly Guid BeatmapDeleted = new("1b000000-0000-4000-8000-000000000003");
    public static readonly Guid SkinBuiltin = new("2a000000-0000-4000-8000-000000000001");
    public static readonly Guid SkinUser = new("2a000000-0000-4000-8000-000000000002");
    public static readonly Guid SkinDeleted = new("2a000000-0000-4000-8000-000000000003");
    public static readonly Guid ScoreLegacy = new("3a000000-0000-4000-8000-000000000001");
    public static readonly Guid ScoreLazer = new("3a000000-0000-4000-8000-000000000002");
    public static readonly Guid ScoreNoBeatmap = new("3a000000-0000-4000-8000-000000000003");
    public static readonly Guid ScoreTaiko = new("3a000000-0000-4000-8000-000000000004");

    public const string NormalOsuFile = "Artist - Title (Mapper) [Normal].osu";
    public const string NormalMd5 = "0123456789abcdef0123456789abcdef";
    public static readonly DateTimeOffset SetADateAdded = new(2024, 1, 2, 3, 4, 5, TimeSpan.Zero);

    /// <summary>The SHA-256 (lower-case hex) of a made-up file content.</summary>
    public static string Hash(string content) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(content)));

    /// <summary>The classes and their properties, editable before <see cref="Create"/>.</summary>
    public static Dictionary<string, (ObjectSchema.ObjectType Type, List<Property> Properties)> Schema() => new()
    {
        ["BeatmapSet"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("ID", RealmValueType.Guid, isPrimaryKey: true),
            Property.Primitive("OnlineID", RealmValueType.Int),
            Property.Primitive("DateAdded", RealmValueType.Date),
            Property.Primitive("DeletePending", RealmValueType.Bool),
            Property.Primitive("Protected", RealmValueType.Bool),
            Property.Primitive("OnlineOffset", RealmValueType.Int),
            Property.ObjectList("Files", "RealmNamedFileUsage"),
            Property.ObjectList("Beatmaps", "Beatmap"),
            // Not read by the helper: reported as unknown.
            Property.Primitive("Status", RealmValueType.Int),
        ]),
        ["Beatmap"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("ID", RealmValueType.Guid, isPrimaryKey: true),
            Property.Primitive("DifficultyName", RealmValueType.String, isNullable: true),
            Property.Object("Ruleset", "Ruleset"),
            Property.Object("Difficulty", "BeatmapDifficulty"),
            Property.Object("Metadata", "BeatmapMetadata"),
            Property.Object("BeatmapSet", "BeatmapSet"),
            Property.Primitive("MD5Hash", RealmValueType.String, isNullable: true),
            Property.Primitive("Hash", RealmValueType.String, isNullable: true),
            Property.Primitive("Length", RealmValueType.Double),
            Property.Primitive("BPM", RealmValueType.Double),
            Property.Primitive("TotalObjectCount", RealmValueType.Int),
            Property.Primitive("StarRating", RealmValueType.Double),
            Property.Primitive("Hidden", RealmValueType.Bool),
            Property.Primitive("LastPlayed", RealmValueType.Date, isNullable: true),
        ]),
        ["BeatmapDifficulty"] = (ObjectSchema.ObjectType.EmbeddedObject,
        [
            Property.Primitive("CircleSize", RealmValueType.Float),
            Property.Primitive("ApproachRate", RealmValueType.Float),
            Property.Primitive("OverallDifficulty", RealmValueType.Float),
            Property.Primitive("DrainRate", RealmValueType.Float),
            Property.Primitive("SliderMultiplier", RealmValueType.Double),
        ]),
        ["BeatmapMetadata"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("Title", RealmValueType.String, isNullable: true),
            Property.Primitive("TitleUnicode", RealmValueType.String, isNullable: true),
            Property.Primitive("Artist", RealmValueType.String, isNullable: true),
            Property.Primitive("ArtistUnicode", RealmValueType.String, isNullable: true),
            Property.Primitive("AudioFile", RealmValueType.String, isNullable: true),
            Property.Primitive("BackgroundFile", RealmValueType.String, isNullable: true),
            Property.Primitive("PreviewTime", RealmValueType.Int),
            Property.Object("Author", "RealmUser"),
        ]),
        ["RealmUser"] = (ObjectSchema.ObjectType.EmbeddedObject,
        [
            Property.Primitive("OnlineID", RealmValueType.Int),
            Property.Primitive("Username", RealmValueType.String, isNullable: true),
        ]),
        ["RealmNamedFileUsage"] = (ObjectSchema.ObjectType.EmbeddedObject,
        [
            Property.Object("File", "File"),
            Property.Primitive("Filename", RealmValueType.String, isNullable: true),
        ]),
        ["File"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("Hash", RealmValueType.String, isPrimaryKey: true, isNullable: true),
        ]),
        ["Ruleset"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("ShortName", RealmValueType.String, isPrimaryKey: true, isNullable: true),
            Property.Primitive("OnlineID", RealmValueType.Int),
        ]),
        ["Score"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("ID", RealmValueType.Guid, isPrimaryKey: true),
            Property.Object("BeatmapInfo", "Beatmap"),
            Property.Primitive("BeatmapHash", RealmValueType.String, isNullable: true),
            Property.Object("Ruleset", "Ruleset"),
            Property.ObjectList("Files", "RealmNamedFileUsage"),
            Property.Primitive("IsLegacyScore", RealmValueType.Bool),
            Property.Primitive("DeletePending", RealmValueType.Bool),
            Property.Primitive("Date", RealmValueType.Date),
        ]),
        ["Skin"] = (ObjectSchema.ObjectType.RealmObject,
        [
            Property.Primitive("ID", RealmValueType.Guid, isPrimaryKey: true),
            Property.Primitive("Name", RealmValueType.String, isNullable: true),
            Property.Primitive("Creator", RealmValueType.String, isNullable: true),
            Property.Primitive("InstantiationInfo", RealmValueType.String, isNullable: true),
            Property.Primitive("Protected", RealmValueType.Bool),
            Property.Primitive("DeletePending", RealmValueType.Bool),
            Property.ObjectList("Files", "RealmNamedFileUsage"),
        ]),
    };

    /// <summary>
    /// Writes the database to <paramref name="path"/> (absolute). With an edited
    /// <paramref name="schema"/>, values of properties that are gone or retyped are skipped.
    /// </summary>
    public static void Create(string path, Dictionary<string, (ObjectSchema.ObjectType Type, List<Property> Properties)>? schema = null)
    {
        schema ??= Schema();
        var builder = new RealmSchema.Builder();
        foreach (var (name, (type, properties)) in schema)
        {
            var objectSchema = new ObjectSchema.Builder(name, type);
            foreach (var property in properties)
                objectSchema.Add(property);
            builder.Add(objectSchema);
        }
        var config = new RealmConfiguration(path) { Schema = builder.Build(), SchemaVersion = SchemaVersion, IsDynamic = true };
        using var realm = Realm.GetInstance(config);
        realm.Write(() => new Filler(realm, schema).Fill());
    }

    private sealed class Filler(
        Realm realm,
        Dictionary<string, (ObjectSchema.ObjectType Type, List<Property> Properties)> schema)
    {
        private readonly Dictionary<string, IRealmObjectBase> files = [];

        private bool Has(string className, string property, RealmValueType? type = null) =>
            schema.TryGetValue(className, out var c)
            && c.Properties.Any(p => p.Name == property
                && (type is null || (p.Type & ~PropertyType.Nullable) == ToPropertyType(type.Value)));

        private static PropertyType ToPropertyType(RealmValueType type) => type switch
        {
            RealmValueType.Int => PropertyType.Int,
            RealmValueType.Bool => PropertyType.Bool,
            RealmValueType.String => PropertyType.String,
            RealmValueType.Date => PropertyType.Date,
            RealmValueType.Float => PropertyType.Float,
            RealmValueType.Double => PropertyType.Double,
            RealmValueType.Guid => PropertyType.Guid,
            _ => throw new ArgumentOutOfRangeException(nameof(type)),
        };

        private void Set(IRealmObjectBase target, string className, string property, RealmValue value)
        {
            var type = value.Type is RealmValueType.Null or RealmValueType.Object ? (RealmValueType?)null : value.Type;
            if (Has(className, property, type))
                target.DynamicApi.Set(property, value);
        }

        private IRealmObjectBase File(string content)
        {
            var hash = Hash(content);
            if (!files.TryGetValue(hash, out var file))
            {
                file = realm.DynamicApi.CreateObject("File", hash);
                files[hash] = file;
            }
            return file;
        }

        private void AddFiles(IRealmObjectBase owner, string className, params (string Name, string Content)[] entries)
        {
            if (!Has(className, "Files"))
                return;
            var list = owner.DynamicApi.GetList<IEmbeddedObject>("Files");
            foreach (var (name, content) in entries)
            {
                var usage = realm.DynamicApi.AddEmbeddedObjectToList(list);
                usage.DynamicApi.Set("File", RealmValue.Object(File(content)));
                usage.DynamicApi.Set("Filename", name);
            }
        }

        public void Fill()
        {
            var osu = realm.DynamicApi.CreateObject("Ruleset", "osu");
            Set(osu, "Ruleset", "OnlineID", 0);
            var taiko = realm.DynamicApi.CreateObject("Ruleset", "taiko");
            Set(taiko, "Ruleset", "OnlineID", 1);

            var metadata = realm.DynamicApi.CreateObject("BeatmapMetadata");
            Set(metadata, "BeatmapMetadata", "Title", "Title");
            Set(metadata, "BeatmapMetadata", "TitleUnicode", "タイトル");
            Set(metadata, "BeatmapMetadata", "Artist", "Artist");
            Set(metadata, "BeatmapMetadata", "ArtistUnicode", "アーティスト");
            Set(metadata, "BeatmapMetadata", "AudioFile", "audio.mp3");
            Set(metadata, "BeatmapMetadata", "BackgroundFile", "bg.jpg");
            Set(metadata, "BeatmapMetadata", "PreviewTime", 12345);
            if (Has("BeatmapMetadata", "Author"))
            {
                var author = realm.DynamicApi.CreateEmbeddedObjectForProperty(metadata, "Author");
                author.DynamicApi.Set("Username", "Mapper");
                author.DynamicApi.Set("OnlineID", 42);
            }

            // Set A: an osu! and a taiko difficulty.
            var setA = realm.DynamicApi.CreateObject("BeatmapSet", SetA);
            Set(setA, "BeatmapSet", "OnlineID", 1001);
            Set(setA, "BeatmapSet", "DateAdded", SetADateAdded);
            Set(setA, "BeatmapSet", "Status", 1);
            Set(setA, "BeatmapSet", "OnlineOffset", -24);
            AddFiles(setA, "BeatmapSet",
                ("audio.mp3", "audio"),
                ("bg.jpg", "background"),
                (NormalOsuFile, "normal.osu"),
                ("Artist - Title (Mapper) [Taiko].osu", "taiko.osu"),
                ("sb/star.png", "star"));
            var normal = Beatmap(setA, BeatmapNormal, osu, metadata, "Normal", NormalMd5, Hash("normal.osu"));
            Set(normal, "Beatmap", "Length", 123456.5);
            Set(normal, "Beatmap", "BPM", 180.0);
            Set(normal, "Beatmap", "TotalObjectCount", 500);
            Set(normal, "Beatmap", "StarRating", 5.25);
            if (Has("Beatmap", "Difficulty"))
            {
                var difficulty = realm.DynamicApi.CreateEmbeddedObjectForProperty(normal, "Difficulty");
                difficulty.DynamicApi.Set("CircleSize", 4.2f);
                difficulty.DynamicApi.Set("ApproachRate", 9f);
                difficulty.DynamicApi.Set("OverallDifficulty", 8f);
                difficulty.DynamicApi.Set("DrainRate", 6f);
                difficulty.DynamicApi.Set("SliderMultiplier", 1.4);
            }
            Beatmap(setA, BeatmapTaiko, taiko, metadata, "Taiko", "fedcba9876543210fedcba9876543210", Hash("taiko.osu"));

            // Set B: being deleted; its difficulty has no .osu file, metadata or difficulty.
            var setB = realm.DynamicApi.CreateObject("BeatmapSet", SetB);
            Set(setB, "BeatmapSet", "OnlineID", -1);
            Set(setB, "BeatmapSet", "DeletePending", true);
            Set(setB, "BeatmapSet", "DateAdded", SetADateAdded.AddDays(1));
            AddFiles(setB, "BeatmapSet", ("audio.ogg", "other audio"));
            Beatmap(setB, BeatmapDeleted, osu, null, null, null, Hash("missing.osu"));

            if (schema.ContainsKey("Skin"))
            {
                var builtin = Skin(SkinBuiltin, "osu! \"argon\" (2022)", "team osu!", isProtected: true);
                Set(builtin, "Skin", "InstantiationInfo", "osu.Game.Skinning.ArgonSkin, osu.Game");
                var user = Skin(SkinUser, "My Skin", "Someone", isProtected: false);
                Set(user, "Skin", "InstantiationInfo", "osu.Game.Skinning.LegacySkin, osu.Game");
                AddFiles(user, "Skin", ("skin.ini", "[General]"), ("cursor.png", "cursor"));
                var deleted = Skin(SkinDeleted, "Old Skin", "Someone", isProtected: false);
                Set(deleted, "Skin", "DeletePending", true);
                AddFiles(deleted, "Skin", ("skin.ini", "[General] old"));
            }

            Score(ScoreLegacy, normal, osu, isLegacy: true, $"{NormalMd5}-133700000.osr");
            Score(ScoreLazer, normal, osu, isLegacy: false, "replay.osr");
            Score(ScoreNoBeatmap, null, osu, isLegacy: false, "replay.osr", content: "orphan replay");
            Score(ScoreTaiko, null, taiko, isLegacy: false, "replay.osr", content: "taiko replay");
        }

        private IRealmObjectBase Beatmap(
            IRealmObjectBase set, Guid id, IRealmObjectBase ruleset, IRealmObjectBase? metadata,
            string? name, string? md5, string hash)
        {
            var beatmap = realm.DynamicApi.CreateObject("Beatmap", id);
            Set(beatmap, "Beatmap", "Ruleset", RealmValue.Object(ruleset));
            if (metadata is not null)
                Set(beatmap, "Beatmap", "Metadata", RealmValue.Object(metadata));
            Set(beatmap, "Beatmap", "BeatmapSet", RealmValue.Object(set));
            if (name is not null)
                Set(beatmap, "Beatmap", "DifficultyName", name);
            if (md5 is not null)
                Set(beatmap, "Beatmap", "MD5Hash", md5);
            Set(beatmap, "Beatmap", "Hash", hash);
            Set(beatmap, "Beatmap", "StarRating", -1.0);
            set.DynamicApi.GetList<IRealmObject>("Beatmaps").Add((IRealmObject)beatmap);
            return beatmap;
        }

        private IRealmObjectBase Skin(Guid id, string name, string creator, bool isProtected)
        {
            var skin = realm.DynamicApi.CreateObject("Skin", id);
            Set(skin, "Skin", "Name", name);
            Set(skin, "Skin", "Creator", creator);
            Set(skin, "Skin", "Protected", isProtected);
            return skin;
        }

        private void Score(
            Guid id, IRealmObjectBase? beatmap, IRealmObjectBase ruleset, bool isLegacy, string file,
            string? content = null)
        {
            var score = realm.DynamicApi.CreateObject("Score", id);
            if (beatmap is not null)
            {
                Set(score, "Score", "BeatmapInfo", RealmValue.Object(beatmap));
                Set(score, "Score", "BeatmapHash", beatmap.DynamicApi.Get<string>("Hash"));
            }
            Set(score, "Score", "Ruleset", RealmValue.Object(ruleset));
            Set(score, "Score", "IsLegacyScore", isLegacy);
            Set(score, "Score", "Date", new DateTimeOffset(2025, 6, 7, 8, 9, 10, TimeSpan.Zero));
            AddFiles(score, "Score", (file, content ?? $"replay {id}"));
        }
    }
}
