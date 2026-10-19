// Writes the tests' synthetic database with an older Realm (see Format23Fixture.csproj).
// From helpers/ord-helper:
//   dotnet run -c Release --project tools/Format23Fixture -- tests/OrdHelper.Tests/Fixtures/format23.realm
if (args.Length != 1)
{
    Console.Error.WriteLine("Usage: Format23Fixture <output .realm file>");
    return 1;
}
var target = Path.GetFullPath(args[0]);
var folder = Directory.CreateTempSubdirectory("format23-");
try
{
    var path = Path.Combine(folder.FullName, "format23.realm");
    OrdHelper.Tests.SyntheticLazerRealm.Create(path);
    var header = File.ReadAllBytes(path)[..24];
    var format = header[20 + (header[23] & 1)];
    if (format != 23)
    {
        Console.Error.WriteLine($"Expected file format 23, got {format}");
        return 1;
    }
    File.Copy(path, target, overwrite: true);
    Console.WriteLine($"Wrote {target} (file format {format})");
    return 0;
}
finally
{
    folder.Delete(recursive: true);
}
