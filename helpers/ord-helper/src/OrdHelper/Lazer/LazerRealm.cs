using OrdHelper.Protocol;
using Realms;
using Realms.Exceptions;

namespace OrdHelper.Lazer;

/// <summary>
/// Opens a copy of osu!lazer's database. The file is always a copy in the cache folder, never
/// lazer's own file: the read-only mode does not take part in Realm's coordination between
/// processes, so another process writing the file while it is open could crash the reader.
/// </summary>
internal static class LazerRealm
{
    /// <summary>
    /// Opens <paramref name="path"/> (absolute) with the dynamic API, without a schema, so that
    /// any schema version of lazer opens. A file in the current file format is opened read-only.
    /// A file in an older format can only be read after Realm upgrades it, which writes to the
    /// file; it is then opened read-write (allowed because it is a copy) and
    /// <c>upgraded</c> is true. A newer format is REALM_FORMAT_NEWER.
    /// </summary>
    public static (Realm Realm, bool Upgraded) Open(string path)
    {
        if (!Path.IsPathFullyQualified(path))
            // A relative path would be resolved against Realm's default folder, not the working folder.
            throw new ArgumentException("The database path must be absolute", nameof(path));
        if (!File.Exists(path))
            throw new HelperException(HelperErrorCode.NotFound, "The database file does not exist");

        var header = RealmFileHeader.Read(path);
        if (header.FileFormat > RealmFileHeader.SupportedFileFormat)
        {
            throw new HelperException(
                HelperErrorCode.RealmFormatNewer,
                $"The database's file format {header.FileFormat} is newer than {RealmFileHeader.SupportedFileFormat}, the newest this helper reads");
        }

        var upgrade = header.FileFormat < RealmFileHeader.SupportedFileFormat;
        var config = new RealmConfiguration(path)
        {
            IsDynamic = true,
            IsReadOnly = !upgrade,
            // Without a schema the version is not checked in read-only mode. When upgrading, a
            // version below the file's would be refused, so the largest one is given; the file
            // is a throwaway copy, so recording that version in it does no harm.
            SchemaVersion = upgrade ? ulong.MaxValue - 1 : 0,
        };
        try
        {
            return (Realm.GetInstance(config), upgrade);
        }
        catch (RealmException error)
        {
            if (upgrade)
                RemoveSideFiles(path);
            throw new HelperException(HelperErrorCode.RealmOpenFailed, error.Message);
        }
    }

    /// <summary>
    /// Removes the files Realm creates next to a database it opens read-write (its lock and
    /// coordination files, and the backup an upgrade keeps). Call after the instance is disposed;
    /// a read-only open creates none of them.
    /// </summary>
    public static void RemoveSideFiles(string path)
    {
        try
        {
            foreach (var suffix in new[] { ".lock", ".note", ".backup-log" })
                File.Delete(path + suffix);
            if (Directory.Exists(path + ".management"))
                Directory.Delete(path + ".management", recursive: true);
            // The upgrade's backup: "<name>.v<old format>.backup.realm".
            var folder = Path.GetDirectoryName(path)!;
            var name = Path.GetFileNameWithoutExtension(path);
            foreach (var backup in Directory.EnumerateFiles(folder, $"{name}.v*.backup.realm"))
                File.Delete(backup);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // Best effort: the files are in the cache folder, and the next read removes them.
        }
    }
}
