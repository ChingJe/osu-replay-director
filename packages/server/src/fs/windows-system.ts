/** Where the programs that ship with Windows are. */

import path from 'node:path';

/**
 * The full path of a program in the Windows `System32` folder (`reg.exe`, `taskkill.exe`).
 * Started by a bare name, Windows looks in the current folder before it looks in `PATH`, so a
 * copy of the program next to wherever the app was launched from would run instead.
 */
export function windowsSystemProgram(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const root = env.SystemRoot ?? env.SYSTEMROOT;
  const windows = root !== undefined && path.win32.isAbsolute(root) ? root : 'C:\\Windows';
  return path.win32.join(windows, 'System32', name);
}
