namespace OrdHelper.Tests;

/// <summary>
/// Saves the synthetic databases for the application's own tests, which talk to the published
/// helper: <c>ORD_HELPER_FIXTURES</c> names the folder (the build script sets it). The file is
/// generated, never committed.
/// </summary>
public sealed class FixtureExport
{
    [Fact]
    public void SavesTheSyntheticDatabase()
    {
        var target = Environment.GetEnvironmentVariable("ORD_HELPER_FIXTURES");
        Assert.SkipWhen(string.IsNullOrEmpty(target), "ORD_HELPER_FIXTURES is not set");
        Directory.CreateDirectory(target!);
        using var folder = new TempFolder();
        var realmPath = folder.File("synthetic.realm");
        SyntheticLazerRealm.Create(realmPath);
        File.Copy(realmPath, Path.Combine(target!, "synthetic.realm"), overwrite: true);
        // The same content in the older file format, which the helper upgrades before reading.
        File.Copy(
            Path.Combine(AppContext.BaseDirectory, "Fixtures", "format23.realm"),
            Path.Combine(target!, "synthetic-format23.realm"),
            overwrite: true);
    }
}
