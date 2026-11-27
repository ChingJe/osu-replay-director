import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  DEVTOOLS_SWITCH,
  STOP_WARNING,
  devToolsEnabled,
  stopWarningScript,
} from '../src/app/devtools.ts';

describe('devToolsEnabled', () => {
  it('is off in a normal run, however the application was started otherwise', () => {
    expect(devToolsEnabled(['electron', '.'], null)).toBe(false);
    expect(devToolsEnabled(['app.exe', '--export', 'a.osr'], undefined)).toBe(false);
    expect(devToolsEnabled(['app.exe', '--devtool'], null)).toBe(false);
  });

  it('is on with --devtools, wherever it stands among the arguments', () => {
    expect(devToolsEnabled(['app.exe', DEVTOOLS_SWITCH], null)).toBe(true);
    expect(devToolsEnabled(['electron', DEVTOOLS_SWITCH, '.'], null)).toBe(true);
  });

  it('is on in development, when there is a dev server', () => {
    expect(devToolsEnabled(['electron', '.'], new URL('http://localhost:5173'))).toBe(true);
  });
});

describe('stopWarningScript', () => {
  it('prints the headline in red and the explanation to the console', () => {
    const logged: unknown[][] = [];
    vm.runInNewContext(stopWarningScript(), {
      console: { log: (...args: unknown[]) => logged.push(args) },
    });
    expect(logged).toHaveLength(2);
    expect(logged[0]![0]).toBe(`%c${STOP_WARNING.headline}`);
    expect(String(logged[0]![1])).toMatch(/color:\s*#ff3b30/);
    expect(String(logged[0]![1])).toMatch(/font-size:\s*64px/);
    expect(logged[1]![0]).toBe(`%c${STOP_WARNING.body}`);
  });

  it('says that pasting is a scam and what it risks', () => {
    expect(STOP_WARNING.headline).toBe('Stop!');
    expect(STOP_WARNING.body).toMatch(/scam/);
    expect(STOP_WARNING.body).toMatch(/files/);
    expect(STOP_WARNING.body).toMatch(/osu! account/);
    expect(STOP_WARNING.body).toMatch(/API keys/);
    expect(STOP_WARNING.body).toMatch(/do not need/);
  });
});
