using OrdHelper.Protocol;

namespace OrdHelper.Lazer;

/// <summary>
/// The 24-byte header of a Realm file: two top refs (8 bytes each), the mnemonic "T-DB", the
/// file format version of each top ref, a reserved byte and flags whose lowest bit selects the
/// current top ref (realm-core's <c>alloc_slab.hpp</c>, Apache-2.0).
/// </summary>
internal readonly record struct RealmFileHeader(int FileFormat)
{
    public const int Size = 24;

    /// <summary>The file format of Realm .NET 20.1.0, the version this helper uses (and osu!lazer).</summary>
    public const int SupportedFileFormat = 24;

    public static RealmFileHeader Read(string path)
    {
        Span<byte> bytes = stackalloc byte[Size];
        using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        {
            if (stream.ReadAtLeast(bytes, Size, throwOnEndOfStream: false) < Size)
                throw new HelperException(HelperErrorCode.RealmOpenFailed, "The file is too short to be a Realm database");
        }
        if (bytes[16] != 'T' || bytes[17] != '-' || bytes[18] != 'D' || bytes[19] != 'B')
            throw new HelperException(HelperErrorCode.RealmOpenFailed, "The file is not a Realm database");
        var current = bytes[23] & 1;
        return new RealmFileHeader(bytes[20 + current]);
    }
}
