/**
 * Looking at the processes running on the machine, for the tests that check a program the app
 * started is gone after the app stopped it (ffmpeg after a cancelled conversion, for one). The
 * listing is asynchronous and bounded, so the tests' own waits and timeouts can cut it short.
 */
import { execFile } from 'node:child_process';
import { readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';

/** A running process: its id, its parent's, the name of its program and its command line. */
export interface ProcessInfo {
  readonly pid: number;
  readonly parent: number;
  readonly name: string;
  readonly commandLine: string;
}

/** How long one listing on Windows may take before it is given up (and its PowerShell ended). */
const LIST_TIMEOUT_MS = 7_500;

/**
 * How many times a listing that was ended for time is asked in all. One listing normally takes
 * about two seconds; an occasional one hangs, and asking again usually finds it quick.
 */
const LIST_ATTEMPTS = 4;

/**
 * The longest one call of `programProcesses` can take: every attempt used up its whole time.
 * A test that waits on such a call must have at least this much room for each call it makes.
 */
export const MAX_LISTING_MS = LIST_TIMEOUT_MS * LIST_ATTEMPTS;

/** A listing that was ended because it took longer than its limit (not one that failed). */
export class ProcessListTimeoutError extends Error {
  constructor(limitMs: number, detail = '') {
    super(
      `Listing the processes timed out after ${limitMs} ms${detail === '' ? '' : `: ${detail}`}`,
    );
    this.name = 'ProcessListTimeoutError';
  }
}

/**
 * Asks `run` for a listing, again when it was ended for time, up to `attempts` times in all.
 * Any other error is thrown at once; when every attempt timed out, the last timeout is thrown.
 */
export async function listWithRetry(
  run: () => Promise<string>,
  attempts = LIST_ATTEMPTS,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ProcessListTimeoutError) || attempt >= attempts) throw error;
    }
  }
}

/** The shape PowerShell's `ConvertTo-Json` gives one process in. */
interface WindowsEntry {
  ProcessId: number;
  ParentProcessId: number;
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
  return `Get-CimInstance Win32_Process -Filter "${query}" | Select-Object ProcessId, ParentProcessId, Name, CommandLine | ConvertTo-Json -Compress`;
}

/** Reads PowerShell's output: nothing for no process, an object for one, an array for several. */
export function parseWindowsList(output: string): ProcessInfo[] {
  const text = output.trim();
  if (text === '') return [];
  const parsed = JSON.parse(text) as WindowsEntry | WindowsEntry[];
  return (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
    pid: entry.ProcessId,
    parent: entry.ParentProcessId,
    name: entry.Name,
    commandLine: entry.CommandLine ?? '',
  }));
}

/** What `execFile` tells of a command that did not end well. */
export interface CommandFailure {
  readonly message: string;
  readonly killed?: boolean;
  readonly signal?: NodeJS.Signals | null;
}

/**
 * The error of a listing whose PowerShell did not end well. When its time is up, `execFile` ends
 * it with a signal and marks it as killed (on Windows too). A query that failed has an exit code
 * and no signal; a missing PowerShell and an output over the limit have neither.
 */
export function listingError(failure: CommandFailure, stderr: string): Error {
  if (failure.killed === true && failure.signal != null)
    return new ProcessListTimeoutError(LIST_TIMEOUT_MS, stderr.trim());
  return new Error(`The processes could not be listed: ${failure.message} ${stderr}`);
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
        if (error) reject(listingError(error, stderr));
        else resolve(stdout);
      },
    );
  });
}

/**
 * The processes now running whose program is `program`: on Windows through PowerShell asked for
 * that program only, on Linux every process of `/proc` (the program is matched afterwards).
 */
export async function runningProcesses(program: string): Promise<ProcessInfo[]> {
  if (process.platform === 'win32') {
    const command = windowsListCommand(program);
    return parseWindowsList(await listWithRetry(() => runPowerShell(command)));
  }
  // The name `ps` shows is the main thread's, which a runtime may rename (Node's is "MainThread").
  // The program's own file name is what the tests mean.
  const found: ProcessInfo[] = [];
  for (const entry of await readdir('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const argv = (await readFile(`/proc/${entry}/cmdline`, 'utf8')).split('\0').filter(Boolean);
      if (argv.length === 0) continue;
      const status = await readFile(`/proc/${entry}/status`, 'utf8');
      const parent = Number(/^PPid:\s+(\d+)/m.exec(status)![1]);
      let exe = argv[0]!;
      try {
        exe = await readlink(`/proc/${entry}/exe`);
      } catch {
        // Not ours to look into: the first word of its command line stands in.
      }
      const name = path.basename(exe);
      found.push({ pid: Number(entry), parent, name, commandLine: argv.join(' ') });
    } catch {
      // The process ended meanwhile.
    }
  }
  return found;
}

/**
 * Of `listed`, the processes of the program `program` (a name, with or without `.exe`, any case)
 * whose command line mentions `marker`.
 */
export function matchProcesses(
  listed: readonly ProcessInfo[],
  program: string,
  marker: string,
): ProcessInfo[] {
  const wanted = program.toLowerCase().replace(/\.exe$/, '');
  return listed.filter((entry) => {
    const name = entry.name.toLowerCase().replace(/\.exe$/, '');
    return name === wanted && entry.commandLine.includes(marker);
  });
}

/**
 * The processes of the program `program` (a name, with or without `.exe`, any case) whose command
 * line mentions `marker`, such as a folder only this test uses. Takes at most `MAX_LISTING_MS`.
 */
export async function programProcesses(program: string, marker: string): Promise<ProcessInfo[]> {
  return matchProcesses(await runningProcesses(program), program, marker);
}
