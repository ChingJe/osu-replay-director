/** The export queue on the taskbar button and the wake lock, as calls of the window and the system. */
import { describe, expect, it, vi } from 'vitest';
import type { ExportQueueState, ExportState, SettingsObject } from '@ord/core';
import { ExportSignals } from '../src/windows/export-signals.ts';

function queue(text: string, paused = false): ExportQueueState {
  const items = text.split(' ').map((word) => {
    const [id, state] = word.split(':');
    return { id, title: id, state: state as ExportState, error: null, progress: null };
  });
  return { items, paused } as unknown as ExportQueueState;
}

/** The signals over a fake window (`null`: the command line has none) and a fake system. */
async function setup(
  options: {
    window?: 'front' | 'behind' | null;
    machine?: SettingsObject | null | 'unreadable';
    queue?: ExportQueueState;
    /** The calls that throw, as they are written in `calls`. */
    broken?: RegExp;
  } = {},
) {
  const { window: place = 'behind', machine = null, broken = /^$/ } = options;
  const calls: string[] = [];
  const warn = vi.fn((_message: string, _error: unknown) => {});
  const call = (text: string): void => {
    calls.push(text);
    if (broken.test(text)) throw new Error(`no ${text}`);
  };
  const listeners = new Map<string, () => void>();
  let destroyed = false;
  let locks = 0;
  const signals = new ExportSignals(
    {
      start: (type) => {
        call(`awake ${type}`);
        return ++locks;
      },
      stop: (id) => call(`asleep ${id}`),
    },
    warn,
  );
  if (place !== null) {
    signals.setWindow({
      isDestroyed: () => destroyed,
      isFocused: () => place === 'front',
      on: (event, listener) => listeners.set(event, listener),
      setProgressBar: (share, bar) => call(`bar ${share} ${bar?.mode ?? ''}`.trim()),
      flashFrame: (on) => call(`flash ${on}`),
    });
  }
  let write: (settings: SettingsObject) => void = () => {};
  const begin = () =>
    signals.begin(
      {
        read: async () => {
          if (machine === 'unreadable') throw new Error('no');
          return { portable: null, machine, notices: [] };
        },
        onMachineChange: (listener) => {
          write = listener;
        },
      },
      { state: () => options.queue ?? { items: [], paused: false } },
    );
  /** What was called since the last look. */
  const since = (): string[] => calls.splice(0);
  return {
    signals,
    begin,
    since,
    warned: () => warn.mock.calls.map(([message]) => message),
    changed: (text: string, paused = false): string[] => {
      signals.heard('export.changed', queue(text, paused));
      return since();
    },
    set: (settings: SettingsObject): string[] => {
      write(settings);
      return since();
    },
    front: (on: boolean): string[] => {
      listeners.get(on ? 'focus' : 'blur')!();
      return since();
    },
    destroy: () => {
      destroyed = true;
    },
  };
}

describe('the export queue on the taskbar and the wake lock', () => {
  it('follow a queue from its first export to its last, telling the system only what changed', async () => {
    const app = await setup();
    await app.begin();
    expect(app.since()).toEqual([]);
    expect(app.changed('a:queued b:queued')).toEqual(['bar 0 normal']);
    expect(app.changed('a:running b:queued')).toEqual(['awake prevent-app-suspension']);
    expect(app.changed('a:running b:queued')).toEqual([]);
    const progress = {
      phase: 'video',
      frame: 50,
      frames: 100,
      renderFps: null,
      etaSeconds: null,
    } as const;
    app.signals.heard('export.progress', { id: 'a', progress });
    expect(app.since()).toEqual(['bar 0.25 normal']);
    app.signals.heard('library.changed', {} as never);
    expect(app.since()).toEqual([]);
    expect(app.changed('a:done b:queued', true)).toEqual(['asleep 1', 'bar 0.5 paused']);
    expect(app.changed('a:done b:running')).toEqual([
      'awake prevent-app-suspension',
      'bar 0.5 normal',
    ]);
    expect(app.changed('a:done b:done')).toEqual(['asleep 2', 'bar -1', 'flash true']);
    expect(app.front(true)).toEqual(['flash false']);
  });

  it('flash again for each failure, and stay red until the application is in front', async () => {
    const app = await setup();
    await app.begin();
    app.changed('a:running b:queued c:queued d:queued');
    expect(app.changed('a:failed b:running c:queued d:queued')).toEqual([
      'bar 0.25 error',
      'flash true',
    ]);
    expect(app.changed('a:failed b:failed c:running d:queued')).toEqual([
      'bar 0.5 error',
      'flash true',
    ]);
    expect(app.front(true)).toEqual(['bar 0.5 normal', 'flash false']);
    expect(app.changed('a:failed b:failed c:failed d:running')).toEqual(['bar 0.75 normal']);
  });

  it('show a queue that waits from the last time once the settings are known', async () => {
    const app = await setup({ queue: queue('a:done b:queued', true) });
    expect(app.since()).toEqual([]);
    await app.begin();
    expect(app.since()).toEqual(['bar 0 paused']);
  });

  it('show nothing of a queue that moves before the settings are known', async () => {
    const app = await setup({
      machine: { exportNotices: { taskbarProgress: false } },
      queue: queue('a:running'),
    });
    expect(app.changed('a:running')).toEqual([]);
    await app.begin();
    expect(app.since()).toEqual(['awake prevent-app-suspension']);
  });

  it('do as the settings say, at once', async () => {
    const off = { taskbarProgress: false, flashWhenFinished: false, keepAwake: false };
    const app = await setup({
      machine: { exportNotices: off },
      queue: queue('a:running b:queued'),
    });
    await app.begin();
    expect(app.since()).toEqual([]);
    expect(app.set({})).toEqual(['awake prevent-app-suspension', 'bar 0 normal']);
    expect(app.set({ exportNotices: { keepAwake: false } })).toEqual(['asleep 1']);
    expect(app.set({ exportNotices: off })).toEqual(['bar -1']);
    expect(app.changed('a:failed b:running')).toEqual([]);
  });

  it('are all on when the settings cannot be read', async () => {
    const app = await setup({ machine: 'unreadable', queue: queue('a:running') });
    await app.begin();
    expect(app.since()).toEqual(['awake prevent-app-suspension', 'bar 0 normal']);
  });

  it('only keep the computer awake on the command line', async () => {
    const app = await setup({ window: null });
    await app.begin();
    expect(app.changed('a:queued b:queued')).toEqual([]);
    expect(app.changed('a:running b:queued')).toEqual(['awake prevent-app-suspension']);
    expect(app.changed('a:failed b:queued')).toEqual(['asleep 1']);
  });

  it('leave a window that is gone alone, and still let the computer sleep', async () => {
    const app = await setup({ window: 'front', queue: queue('a:running') });
    await app.begin();
    app.since();
    app.destroy();
    expect(app.changed('a:cancelled')).toEqual(['asleep 1']);
  });

  it('leave the queue alone when the taskbar, the flash and the wake lock fail, and log each once', async () => {
    const app = await setup({ broken: /bar|flash|awake|asleep/ });
    await app.begin();
    expect(app.changed('a:queued b:queued')).toEqual(['bar 0 normal']);
    expect(app.changed('a:running b:queued')).toEqual(['awake prevent-app-suspension']);
    expect(app.changed('a:failed b:running')).toEqual([
      'awake prevent-app-suspension',
      'bar 0.5 error',
      'flash true',
    ]);
    expect(app.front(true)).toEqual([
      'awake prevent-app-suspension',
      'bar 0.5 normal',
      'flash false',
    ]);
    expect(app.warned()).toEqual([
      'The progress on the taskbar button could not be shown.',
      'The computer could not be kept from going to sleep.',
      'The taskbar button could not be made to flash.',
    ]);
  });

  it('let the computer sleep at the next change when that failed', async () => {
    const app = await setup({ window: null, broken: /asleep/ });
    await app.begin();
    app.changed('a:running b:queued');
    expect(app.changed('a:done b:queued', true)).toEqual(['asleep 1']);
    expect(app.changed('a:done b:queued', true)).toEqual(['asleep 1']);
    expect(app.warned()).toHaveLength(1);
  });
});
