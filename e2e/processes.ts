/**
 * Looking at the processes running on the machine, for the tests that check a program the app
 * started is gone after the app stopped it (ffmpeg after a cancelled conversion, for one). The
 * listing is asynchronous and bounded, so the tests' own waits and timeouts can cut it short.
 */
import { execFile } from 'node:child_process';
import { readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';

/** A running process: its id, the name of its program and its command line. */
export interface ProcessInfo {
  readonly pid: number;
  readonly name: string;
  readonly commandLine: string;
}

/** How long one listing on Windows may take before it is given up (and its PowerShell ended). */
const LIST_TIMEOUT_MS = 15_000;

/** The shape PowerShell's `ConvertTo-Json` gives one process in. */
interface WindowsEntry {
  ProcessId: number;
  Name: string;
  CommandLine: string | null;
}

/**
 * The PowerShell command that lists, as JSON, the processes of the program `program` (a name
 * without `.exe`). The filter runs inside the system query, so only those processes are
 * serialised, not every process of the machine. The name is limited to the characters of a
 * program's file name so that it can sit inside the quoted query without escaping.
 */
export function windowsListCommand(program: string): string {
  if (!/^[\w.-]+$/.test(program)) throw new Error(`Not a program name: ${JSON.stringify(program)}`);
  const query = `Name='${program.replace(/\.exe$/i, '')}.exe'`;
  return `Get-CimInstance Win32_Process -Filter "${query}" | Select-Object ProcessId, Name, CommandLine | ConvertTo-Json -Compress`;
}

/** Reads PowerShell's output: nothing for no process, an object for one, an array for several. */
export function parseWindowsList(output: string): ProcessInfo[] {
  const text = output.trim();
  if (text === '') return [];
  const parsed = JSON.parse(text) as WindowsEntry | WindowsEntry[];
  return (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
    pid: entry.ProcessId,
    name: entry.Name,
    commandLine: entry.CommandLine ?? '',
  }));
}

/** Runs the PowerShell command, giving up (and ending it) after `LIST_TIMEOUT_MS`. */
function runPowerShell(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', command],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        timeout: LIST_TIMEOUT_MS,
      },
      (error, stdout, stderr) => {
        if (error)
          reject(new Error(`The processes could not be listed: ${error.message} ${stderr}`));
        else resolve(stdout);
      },
    );
  });
}

/**
 * The processes now running whose program is `program`: on Windows through PowerShell asked for
 * that program only, on Linux every process of `/proc` (the program is matched afterwards).
 */
async function runningProcesses(program: string): Promise<ProcessInfo[]> {
  if (process.platform === 'win32') {
    return parseWindowsList(await runPowerShell(windowsListCommand(program)));
  }
  // The name `ps` shows is the main thread's, which a runtime may rename (Node's is "MainThread").
  // The program's own file name is what the tests mean.
  const found: ProcessInfo[] = [];
  for (const entry of await readdir('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const argv = (await readFile(`/proc/${entry}/cmdline`, 'utf8')).split('\0').filter(Boolean);
      if (argv.length === 0) continue;
      let exe = argv[0]!;
      try {
        exe = await readlink(`/proc/${entry}/exe`);
      } catch {
        // Not ours to look into: the first word of its command line stands in.
      }
      found.push({ pid: Number(entry), name: path.basename(exe), commandLine: argv.join(' ') });
    } catch {
      // The process ended meanwhile.
    }
  }
  return found;
}

/**
 * The processes of the program `program` (a name, with or without `.exe`, any case) whose command line
 * mentions `marker`, such as a folder only this test uses.
 */
export async function programProcesses(program: string, marker: string): Promise<ProcessInfo[]> {
  const wanted = program.toLowerCase().replace(/\.exe$/, '');
  return (await runningProcesses(wanted)).filter((entry) => {
    const name = entry.name.toLowerCase().replace(/\.exe$/, '');
    return name === wanted && entry.commandLine.includes(marker);
  });
}
