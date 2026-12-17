import { describe, expect, it, vi } from 'vitest';
import {
  createStartupTimeline,
  loadMainPage,
  watchChildProcesses,
} from '../src/app/startup-timeline.ts';
import type { ChildProcessEvents, StartupPage } from '../src/app/startup-timeline.ts';

/** A log that keeps what is written: [level, text]. */
function recordingLog() {
  const lines: [string, string][] = [];
  return {
    lines,
    log: {
      note: (message: string) => void lines.push(['info', message]),
      warn: (message: string) => void lines.push(['warn', message]),
    },
  };
}

/** A page that tells its listeners when the test says so, and whose `loadURL` the test settles. */
function fakePage() {
  const listeners = new Map<string, (...args: never[]) => void>();
  let settle: { resolve(): void; reject(error: unknown): void } | null = null;
  const page: StartupPage = {
    on(event: string, listener: (...args: never[]) => void) {
      listeners.set(event, listener);
      return page;
    },
    loadURL: () =>
      new Promise<void>((resolve, reject) => {
        settle = { resolve, reject };
      }),
  } as StartupPage;
  const emit = (event: string, ...args: unknown[]) =>
    (listeners.get(event) as (...a: unknown[]) => void)(...args);
  return { page, emit, settle: () => settle! };
}

/** The timeline over a clock the test sets. */
function timelineAt(clock: { now: number }) {
  const { lines, log } = recordingLog();
  return { lines, timeline: createStartupTimeline(log, () => clock.now) };
}

describe('the startup timeline', () => {
  it('writes each step with the milliseconds since the process began, a problem as a warning', () => {
    const clock = { now: 12.4 };
    const { lines, timeline } = timelineAt(clock);
    timeline.mark('ready');
    clock.now = 2310.6;
    timeline.problem('something went wrong');
    expect(lines).toEqual([
      ['info', 'Startup +12 ms: ready'],
      ['warn', 'Startup +2311 ms: something went wrong'],
    ]);
  });

  it('counts from the start of the process unless told another clock', () => {
    const { lines, log } = recordingLog();
    createStartupTimeline(log).mark('first');
    expect(lines[0]![1]).toMatch(/^Startup \+\d+ ms: first$/);
  });
});

describe('loading the main page', () => {
  it('writes that the page loaded', () => {
    const { lines, timeline } = timelineAt({ now: 100 });
    const { page, emit } = fakePage();
    loadMainPage(page, 'ord://app/index.html', timeline);
    emit('did-finish-load');
    expect(lines).toEqual([['info', 'Startup +100 ms: page loaded']]);
  });

  it('writes a failed main frame with the error code and the URL, and leaves a sub-frame out', () => {
    const { lines, timeline } = timelineAt({ now: 5 });
    const { page, emit } = fakePage();
    loadMainPage(page, 'ord://app/index.html', timeline);
    emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'ord://app/index.html', true, 1, 2);
    emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'ord://app/frame.html', false, 1, 3);
    expect(lines).toEqual([
      [
        'warn',
        'Startup +5 ms: page failed to load: ERR_NAME_NOT_RESOLVED (code -105), ord://app/index.html',
      ],
    ]);
  });

  it('writes the page’s process ending before the page loaded, and not after', () => {
    const { lines, timeline } = timelineAt({ now: 7 });
    const { page, emit } = fakePage();
    loadMainPage(page, 'ord://app/index.html', timeline);
    emit('render-process-gone', {}, { reason: 'crashed', exitCode: 139 });
    emit('did-finish-load');
    emit('render-process-gone', {}, { reason: 'killed', exitCode: 9 });
    expect(lines.map(([, text]) => text)).toEqual([
      "Startup +7 ms: the page's process ended before the page loaded: crashed, exit code 139",
      'Startup +7 ms: page loaded',
    ]);
  });

  it('catches a loadURL that rejects and writes one line saying the page had not loaded', async () => {
    const { lines, timeline } = timelineAt({ now: 40 });
    const { page, settle } = fakePage();
    loadMainPage(page, 'ord://app/index.html', timeline);
    settle().reject(new Error('Render frame was disposed before WebFrameMain could be accessed'));
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    expect(lines).toEqual([
      [
        'warn',
        'Startup +40 ms: loadURL was rejected: Render frame was disposed before WebFrameMain could be accessed; the page has not loaded yet',
      ],
    ]);
  });

  it('says on the line of the page that loaded after a rejected loadURL that it was rejected', async () => {
    const { lines, timeline } = timelineAt({ now: 1 });
    const { page, emit, settle } = fakePage();
    loadMainPage(page, 'ord://app/index.html', timeline);
    settle().reject(new Error('Render frame was disposed'));
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    emit('did-finish-load');
    expect(lines[1]).toEqual([
      'info',
      'Startup +1 ms: page loaded (after loadURL was rejected: Render frame was disposed)',
    ]);
  });

  it('writes nothing for a loadURL that resolves', async () => {
    const { lines, timeline } = timelineAt({ now: 1 });
    const { page, settle } = fakePage();
    loadMainPage(page, 'ord://app/index.html', timeline);
    settle().resolve();
    await Promise.resolve();
    expect(lines).toEqual([]);
  });
});

describe('the processes of Chromium that end', () => {
  it('writes one that ended badly, with its kind, name and code, and not a clean exit', () => {
    const { lines, timeline } = timelineAt({ now: 9 });
    let listener: Parameters<ChildProcessEvents['on']>[1] | null = null;
    watchChildProcesses(
      {
        on: (_event, next) => {
          listener = next;
        },
      },
      timeline,
    );
    listener!({}, { type: 'GPU', reason: 'crashed', exitCode: 11 });
    listener!({}, { type: 'Utility', reason: 'launch-failed', exitCode: 1, name: 'Audio Service' });
    listener!({}, { type: 'Utility', reason: 'clean-exit', exitCode: 0, name: 'Audio Service' });
    expect(lines.map(([, text]) => text)).toEqual([
      'Startup +9 ms: a GPU process ended: crashed, exit code 11',
      'Startup +9 ms: a Utility process Audio Service ended: launch-failed, exit code 1',
    ]);
  });
});
