// ord-helper: the .NET helper of osu-replay-director. It reads what Node cannot read by itself
// (osu!lazer's Realm database) and answers requests from the application over standard input
// and output; see Protocol/HelperHost.cs. Diagnostics go to standard error.
using System.Text;
using OrdHelper.Protocol;
using Realms.Logging;

using var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
using var output = Console.OpenStandardOutput();
var log = TextWriter.Synchronized(new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = true });

// Standard output carries the protocol only. Anything a library prints there would break it, so
// Console.Out goes to standard error, and so does Realm's log (by default Realm logs to the
// console's standard output, for example when it upgrades a file).
Console.SetOut(log);
RealmLogger.Default = RealmLogger.Function((level, category, message) => log.WriteLine($"[realm {level} {category}] {message}"));
RealmLogger.SetLogLevel(LogLevel.Warn);

new HelperHost(input, output, log).Run();
return 0;
