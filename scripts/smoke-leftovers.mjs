// The smoke test's check that a run leaves nothing of the package running: lists the processes
// whose executable lies in the package's folder (never by name: other copies of the app may be
// running on the same computer), ends each by its process id, and records a failure.
import { spawnSync } from 'node:child_process';
import { readdirSync, readlinkSync } from 'node:fs';
import path from 'node:path';

const windows = process.platform === 'win32';

const PROCESS_LIST_SCRIPT =
  '$d = $env:PACKAGE_FOLDER; Get-CimInstance Win32_Process | ' +
  'Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [System.StringComparison]::OrdinalIgnoreCase) } | ' +
  'ForEach-Object { "$($_.ProcessId)`t$($_.ExecutablePath)" }';

/** The processes whose executable lies in `folder`: [{ pid, exe }]. Throws when it cannot list. */
export function processesUnder(folder) {
  const prefix = folder.endsWith(path.sep) ? folder : folder + path.sep;
  if (windows) {
    const listed = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', PROCESS_LIST_SCRIPT],
      {
        encoding: 'utf8',
        env: { ...process.env, PACKAGE_FOLDER: prefix },
        windowsHide: true,
        timeout: 60_000,
      },
    );
    if (listed.status !== 0) {
      throw new Error(`the process list could not be read (${listed.stderr || listed.error})`);
    }
    return listed.stdout
      .split(/\r?\n/)
      .filter((line) => line.includes('\t'))
      .map((line) => {
        const [pid, exe] = line.split('\t');
        return { pid: Number(pid), exe };
      });
  }
  const found = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const exe = readlinkSync(`/proc/${name}/exe`).replace(/ \(deleted\)$/, '');
      if (exe.startsWith(prefix)) found.push({ pid: Number(name), exe });
    } catch {
      // Ended meanwhile, or not ours to look at.
    }
  }
  return found;
}

/** Ends the process `pid` and nothing else. */
export function endProcess(pid) {
  if (windows) {
    spawnSync('taskkill', ['/pid', String(pid), '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Gone already.
    }
  }
}

/**
 * Records a failure through `check(ok, what)` when a process of `packageDir` is alive, and ends
 * each by its id. A process that was only just stopped gets `graceMs` to go first.
 */
export async function checkNothingLeft(packageDir, when, check, graceMs = 10_000) {
  let left;
  try {
    const deadline = Date.now() + graceMs;
    for (;;) {
      left = processesUnder(packageDir);
      if (left.length === 0 || Date.now() >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } catch (error) {
    check(false, `no process of the package is left ${when} (${error.message})`);
    return;
  }
  for (const { pid } of left) endProcess(pid);
  check(
    left.length === 0,
    `no process of the package is left ${when}${left.map((entry) => ` [${entry.pid} ${entry.exe}]`).join('')}`,
  );
}
