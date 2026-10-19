namespace OrdHelper.Tests;

/// <summary>
/// Creates symbolic links, or skips the test where the system does not allow it (Windows
/// without Developer Mode or administrator rights).
/// </summary>
internal static class Links
{
    public static void Directory(string path, string target) =>
        Create(() => System.IO.Directory.CreateSymbolicLink(path, target));

    public static void File(string path, string target) =>
        Create(() => System.IO.File.CreateSymbolicLink(path, target));

    private static void Create(Action create)
    {
        try
        {
            create();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            Assert.Skip($"Symbolic links cannot be created here: {error.Message}");
        }
    }
}
