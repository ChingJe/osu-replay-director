/**
 * Looking at the processes running on the machine, for the tests that check a program the app
 * started is gone after the app stopped it (ffmpeg after a cancelled conversion, for one).
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';

/** A running process: its id, the name of its program and its command line. */
export interface ProcessInfo {
  readonly pid: number;
  readonly name: string;
  readonly commandLine: string;
}

/** The PowerShell command that lists the processes as JSON. */
const WINDOWS_LIST =
  'Get-CimInstance Win32_Process | Select-Object ProcessId, Name, CommandLine | ConvertTo-Json -Compress';

/** Every process now running (on Windows through PowerShell, on Linux through `/proc`). */
export function runningProcesses(): ProcessInfo[] {
  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
    );
    if (result.status !== 0) throw new Error(`The processes could not be listed: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout) as
      | { ProcessId: number; Name: string; CommandLine: string | null }
      | { ProcessId: number; Name: string; CommandLine: string | null }[];
    return (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
      pid: entry.ProcessId,
      name: entry.Name,
      commandLine: entry.CommandLine ?? '',
    }));
  }
  // The name `ps` shows is the main thread's, which a runtime may rename (Node's is "MainThread").
  // The program's own file name is what the tests mean.
  const found: ProcessInfo[] = [];
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const argv = readFileSync(`/proc/${entry}/cmdline`, 'utf8').split('\0').filter(Boolean);
      if (argv.length === 0) continue;
      let program = argv[0]!;
      try {
        program = readlinkSync(`/proc/${entry}/exe`);
      } catch {
        // Not ours to look into: the first word of its command line stands in.
      }
      found.push({ pid: Number(entry), name: path.basename(program), commandLine: argv.join(' ') });
    } catch {
      // The process ended meanwhile.
    }
  }
  return found;
}

/**
 * The processes of the program `program` (a name without `.exe`, any case) whose command line
 * mentions `marker`, such as a folder only this test uses.
 */
export function programProcesses(program: string, marker: string): ProcessInfo[] {
  const wanted = program.toLowerCase();
  return runningProcesses().filter((entry) => {
    const name = entry.name.toLowerCase().replace(/\.exe$/, '');
    return name === wanted && entry.commandLine.includes(marker);
  });
}
