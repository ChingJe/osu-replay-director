namespace OrdHelper.Lazer;

/// <summary>The broad type of a property: nullability and the exact number width are ignored.</summary>
internal enum PropertyKind
{
    Integer,
    Float,
    Bool,
    String,
    Date,
    Guid,
    /// <summary>A link to an object of <see cref="RequiredProperty.Target"/>.</summary>
    Object,
    /// <summary>A list of objects of <see cref="RequiredProperty.Target"/>.</summary>
    List,
}

/// <param name="Optional">Without it (or with it retyped) the index is still read.</param>
internal sealed record RequiredProperty(string Name, PropertyKind Kind, string? Target = null, bool Optional = false);

/// <summary>
/// The classes and properties of osu!lazer's database (<c>client.realm</c>) the index is read
/// from, by their persisted names. Anything else in the file is ignored, so lazer may add
/// classes and properties freely; a missing or retyped one that is not optional stops the read
/// with REALM_SCHEMA_UNSUPPORTED. The names follow osu!lazer's models (ppy/osu, MIT):
/// BeatmapSetInfo, BeatmapInfo, BeatmapDifficulty, BeatmapMetadata, RealmUser,
/// RealmNamedFileUsage, RealmFile, RulesetInfo, ScoreInfo and SkinInfo.
/// </summary>
internal static class RequiredSchema
{
    public static readonly IReadOnlyDictionary<string, IReadOnlyList<RequiredProperty>> Classes =
        new Dictionary<string, IReadOnlyList<RequiredProperty>>
        {
            ["BeatmapSet"] =
            [
                new("ID", PropertyKind.Guid),
                new("OnlineID", PropertyKind.Integer),
                new("DateAdded", PropertyKind.Date),
                new("DeletePending", PropertyKind.Bool),
                new("Protected", PropertyKind.Bool),
                // Added with version 53 of lazer's schema (osu.Game/Database/RealmAccess.cs).
                new("OnlineOffset", PropertyKind.Integer, Optional: true),
                new("Files", PropertyKind.List, "RealmNamedFileUsage"),
                new("Beatmaps", PropertyKind.List, "Beatmap"),
            ],
            ["Beatmap"] =
            [
                new("ID", PropertyKind.Guid),
                new("DifficultyName", PropertyKind.String),
                new("Ruleset", PropertyKind.Object, "Ruleset"),
                new("Difficulty", PropertyKind.Object, "BeatmapDifficulty"),
                new("Metadata", PropertyKind.Object, "BeatmapMetadata"),
                new("MD5Hash", PropertyKind.String),
                new("Hash", PropertyKind.String),
                new("Length", PropertyKind.Float),
                new("BPM", PropertyKind.Float),
                new("TotalObjectCount", PropertyKind.Integer),
                new("StarRating", PropertyKind.Float),
                new("Hidden", PropertyKind.Bool),
            ],
            ["BeatmapDifficulty"] =
            [
                new("CircleSize", PropertyKind.Float),
                new("ApproachRate", PropertyKind.Float),
                new("OverallDifficulty", PropertyKind.Float),
                new("DrainRate", PropertyKind.Float),
            ],
            ["BeatmapMetadata"] =
            [
                new("Title", PropertyKind.String),
                new("TitleUnicode", PropertyKind.String),
                new("Artist", PropertyKind.String),
                new("ArtistUnicode", PropertyKind.String),
                new("AudioFile", PropertyKind.String),
                new("BackgroundFile", PropertyKind.String),
                new("PreviewTime", PropertyKind.Integer),
                new("Author", PropertyKind.Object, "RealmUser"),
            ],
            ["RealmUser"] = [new("Username", PropertyKind.String)],
            ["RealmNamedFileUsage"] =
            [
                new("File", PropertyKind.Object, "File"),
                new("Filename", PropertyKind.String),
            ],
            ["File"] = [new("Hash", PropertyKind.String)],
            ["Ruleset"] = [new("ShortName", PropertyKind.String)],
            ["Score"] =
            [
                new("ID", PropertyKind.Guid),
                new("BeatmapInfo", PropertyKind.Object, "Beatmap"),
                new("BeatmapHash", PropertyKind.String),
                new("Ruleset", PropertyKind.Object, "Ruleset"),
                new("Files", PropertyKind.List, "RealmNamedFileUsage"),
                new("IsLegacyScore", PropertyKind.Bool),
                new("DeletePending", PropertyKind.Bool),
                new("Date", PropertyKind.Date),
            ],
            ["Skin"] =
            [
                new("ID", PropertyKind.Guid),
                new("Name", PropertyKind.String),
                new("Creator", PropertyKind.String),
                new("InstantiationInfo", PropertyKind.String),
                new("Protected", PropertyKind.Bool),
                new("DeletePending", PropertyKind.Bool),
                new("Files", PropertyKind.List, "RealmNamedFileUsage"),
            ],
        };
}
