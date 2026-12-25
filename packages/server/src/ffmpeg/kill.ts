// On Windows the program found may be a shim (scoop, chocolatey) whose child is the real ffmpeg, so
// the whole tree is ended; elsewhere SIGKILL, as ffmpeg can ignore SIGTERM while an encoder hangs.

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { windowsSystemProgram } from '../fs/windows-system.ts';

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
