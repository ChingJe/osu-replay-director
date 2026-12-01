import { describe, expect, it } from 'vitest';
import { findUnhiddenChildren } from '../../../scripts/check-child-processes.mjs';

const lines = (text: string) => findUnhiddenChildren(text).map((found) => found.line);
const IMPORT = "import { spawn, spawnSync, execFile } from 'node:child_process';";

describe('the check that child processes are started with windowsHide', () => {
  it('finds a call without the option and passes one with it', () => {
    const text = [
      IMPORT,
      "spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });",
      "spawn('ffmpeg', [], { stdio: 'inherit', windowsHide: true });",
      "spawn('ffmpeg');",
      "execFile('reg.exe', ['query'], { ...options, windowsHide: true }, done);",
    ].join('\n');
    expect(lines(text)).toEqual([2, 4]);
  });

  it('reads the option across lines and after a spread', () => {
    const text = [
      IMPORT,
      'spawnSync(',
      '  FFMPEG,',
      "  ['-i', file],",
      '  {',
      '    ...shared,',
      '    windowsHide: true,',
      '  },',
      ');',
    ].join('\n');
    expect(lines(text)).toEqual([]);
  });

  it('does not count the option named in a comment or a string', () => {
    const text = [
      IMPORT,
      "spawn('x', [], { stdio: 'pipe' /* windowsHide */ });",
      "spawn('x', ['windowsHide'], {});",
    ].join('\n');
    expect(lines(text)).toEqual([2, 3]);
  });

  it('follows renamed imports, namespace imports and require', () => {
    expect(
      lines(["import { spawn as start } from 'child_process';", "start('x', []);"].join('\n')),
    ).toEqual([2]);
    expect(
      lines(["import * as cp from 'node:child_process';", "cp.execFileSync('x', []);"].join('\n')),
    ).toEqual([2]);
    expect(
      lines(["const { fork } = require('node:child_process');", "fork('worker.js');"].join('\n')),
    ).toEqual([2]);
  });

  it('reports the function passed on, and checks one that is called at once', () => {
    const text = [
      IMPORT,
      'const run = promisify(execFile);',
      "await promisify(execFile)('x', [], { windowsHide: true });",
      "(options.spawnProcess ?? spawn)('x', [], { windowsHide: true });",
      "(options.spawnProcess ?? spawn)('x', []);",
    ].join('\n');
    expect(lines(text)).toEqual([2, 5]);
  });

  it('ignores types, keys of the same name, methods and files without the module', () => {
    const text = [
      "import { spawn, type ChildProcess } from 'node:child_process';",
      'const start: typeof spawn = (...args: Parameters<typeof spawn>) => run(args);',
      'const seams = { spawn: fake };',
      'worker.spawn();',
    ].join('\n');
    expect(lines(text)).toEqual([]);
    expect(lines("spawn('x');\nexecFileSync('y');")).toEqual([]);
    expect(lines("import type { ChildProcess } from 'node:child_process';\nspawn('x');")).toEqual(
      [],
    );
  });
  it('takes only true or false, and false only with a comment that says why', () => {
    const text = [
      IMPORT,
      "spawn('x', [], { windowsHide: hide });",
      "spawn('x', [], { windowsHide });",
      "spawn('app', [], { windowsHide: false });",
      "spawn('app', [], { windowsHide: false }); // the app shows its own window",
      '// The app shows its own window.',
      "spawn('app', [], { windowsHide: false });",
      "spawn('x', [], { windowsHide: true });",
    ].join('\n');
    expect(lines(text)).toEqual([2, 3, 4]);
  });

  it('follows the named imports beside a default import, and the module loaded in the call', () => {
    expect(
      lines(["import cp, { spawn } from 'node:child_process';", "spawn('x');"].join('\n')),
    ).toEqual([2]);
    expect(lines("require('child_process').spawnSync('x', []);")).toEqual([1]);
    expect(lines("(await import('node:child_process')).execFile('x', [], done);")).toEqual([1]);
    expect(lines("require('node:child_process').spawn('x', [], { windowsHide: true });")).toEqual(
      [],
    );
    expect(lines("// require('child_process').spawn('x')")).toEqual([]);
  });
});
