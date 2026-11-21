/**
 * Ending an ffmpeg process for good. On Windows the program found may be a shim (scoop,
 * chocolatey) that started the real ffmpeg as its child, so the whole tree is ended with
 * `taskkill /t /f`; when taskkill cannot start or fails, the process itself is killed. Elsewhere
 * the process gets SIGKILL: ffmpeg can ignore a single SIGTERM while a hardware encoder hangs in
 * its initialisation.
 */

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { windowsSystemProgram } from '../fs/windows-system.ts';

/** Ends `child` (and on Windows its child processes); does nothing once it has ended. */
export function killProcessTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid !== undefined) {
    const killer = spawn(
      windowsSystemProgram('taskkill.exe'),
      ['/pid', String(child.pid), '/t', '/f'],
      {
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    killer.on('error', () => child.kill());
    killer.on('exit', (code) => {
      if (code !== 0) child.kill();
    });
  } else {
    child.kill('SIGKILL');
  }
}
