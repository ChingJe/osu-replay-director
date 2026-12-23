/**
 * The export queue panel while its exports run: an update changes the rows in place, so that the
 * button under a press or with the focus stays the same element, and does what its row says then.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportProgress, ExportQueueItem, ExportState } from '@ord/core';
import { QueueFailures } from '../src/export-ui/queue-failures.ts';
import { createQueuePanel } from '../src/export-ui/queue-panel.ts';
import { showToast } from '../src/ui/toast.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

vi.mock('../src/ui/toast.ts', () => ({
  showToast: vi.fn(() => ({ dismiss: () => {}, remove: () => {} })),
}));

const PROGRESS: ExportProgress = {
  phase: 'video',
  frame: 25,
  frames: 100,
  renderFps: 60,
  etaSeconds: 1,
};

function item(id: string, state: ExportState, more: object = {}): ExportQueueItem {
  return {
    id,
    state,
    title: `Title ${id}`,
    fileName: `${id}.mp4`,
    warnings: [],
    error: null,
    bytes: null,
    peakLimited: null,
    progress: state === 'running' ? PROGRESS : null,
    ...more,
  } as unknown as ExportQueueItem;
}

let tell: (name: string, payload: unknown) => void;
let asked: [string, unknown][];
let answer: (name: string) => Promise<unknown>;
let focused: boolean;
let onWindow: Map<string, () => void>;

/** The panel, open, with `items` in the queue. */
function openPanel(items: ExportQueueItem[]): void {
  const panel = createQueuePanel();
  tell('export.changed', { items, paused: false });
  (panel.button as unknown as FakeElement).click();
}

function rowOf(id: string): FakeElement {
  return FakeElement.body.querySelector(`[data-export-id="${id}"]`)!;
}

function action(id: string, name: string): FakeElement | null {
  return rowOf(id).querySelector(`[data-queue-action="${name}"]`);
}

/** The names of the buttons of a row, in order. */
function actions(id: string): (string | null)[] {
  return allOf(rowOf(id), '[data-queue-action]').map((button) =>
    button.getAttribute('data-queue-action'),
  );
}

beforeEach(() => {
  installFakeDom();
  const listeners = new Map<string, (payload: unknown) => void>();
  asked = [];
  answer = () => new Promise(() => {});
  focused = true;
  onWindow = new Map();
  vi.mocked(showToast).mockClear();
  Object.assign(document, { hasFocus: () => focused });
  tell = (name, payload) => listeners.get(name)!(payload);
  vi.stubGlobal('window', {
    innerWidth: 1000,
    addEventListener: (type: string, listener: () => void) => onWindow.set(type, listener),
    ord: {
      on: (name: string, listener: (payload: unknown) => void) => {
        listeners.set(name, listener);
        return () => {};
      },
      invoke: (name: string, request: unknown) => {
        asked.push([name, request]);
        return answer(name);
      },
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('the export queue panel', () => {
  it('clears no complete video that lacks only its name: its own row deletes it, and says so', () => {
    const unnamed = item('b', 'failed', { error: 'No name.', bytes: 4 });
    openPanel([item('a', 'done', { bytes: 4 }), unnamed, item('c', 'failed')]);
    const clear = allOf(FakeElement.body, '[data-queue-action="clear"]')[0]!;
    clear.click();
    expect(asked.at(-1)).toEqual(['export.remove', { ids: ['a', 'c'] }]);
    expect(action('b', 'remove')!.getAttribute('data-tip')).toMatch(/delete the video/);
    expect(action('c', 'remove')!.getAttribute('data-tip')).toBe('Remove from the list');
    action('b', 'remove')!.click();
    expect(asked.at(-1)).toEqual(['export.remove', { ids: ['b'] }]);
    tell('export.changed', { items: [unnamed], paused: false });
    expect(clear.hidden).toBe(true);
  });

  it('names every file of an export in the tooltip, and tells of missing values once it is done', () => {
    const youtube = { youtubeFiles: 'both', fileName: 'Ann - Song (2).mp4' };
    openPanel([
      item('a', 'done', { ...youtube, warnings: ['It lacks its values.'] }),
      item('b', 'queued', youtube),
      item('c', 'queued'),
    ]);
    const file = (id: string): FakeElement => rowOf(id).querySelector('.queue-item__file')!;
    expect(file('a').textContent).toBe('Ann - Song (2).mp4');
    expect(file('a').getAttribute('data-tip')).toBe('Ann - Song (2).mp4 + .png + .txt');
    expect(file('c').getAttribute('data-tip')).toBe('c.mp4');
    expect(rowOf('a').querySelector('[data-queue-warnings]')!.textContent).toBe(
      'It lacks its values.',
    );
    expect(rowOf('b').querySelector('[data-queue-warnings]')).toBeNull();
  });

  it('closes at Esc, unless a dialog is over it', () => {
    openPanel([item('a', 'queued')]);
    const panel = rowOf('a').closest('[hidden], .queue-panel')!;
    const pressEscape = (): boolean => {
      const event = { code: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() };
      (onWindow.get('keydown') as unknown as (event: object) => void)(event);
      return event.preventDefault.mock.calls.length > 0;
    };
    const dialog = new FakeElement('dialog');
    dialog.showModal();
    FakeElement.body.append(dialog);
    expect(pressEscape()).toBe(false);
    expect(panel.hidden).toBe(false);
    dialog.remove();
    expect(pressEscape()).toBe(true);
    expect(panel.hidden).toBe(true);
  });

  it('keeps the icon of the pause button until the queue is paused or goes on', () => {
    openPanel([item('a', 'running')]);
    const pause = (): FakeElement =>
      allOf(FakeElement.body, 'button').find((button) =>
        /^(Pause|Resume)$/.test(button.textContent.trim()),
      )!;
    const [button, shown] = [pause(), pause().firstChild];
    tell('export.changed', { items: [item('a', 'running')], paused: false });
    expect(pause() === button).toBe(true);
    expect(pause().firstChild === shown).toBe(true);
    tell('export.changed', { items: [item('a', 'running')], paused: true });
    expect(pause().textContent.trim()).toBe('Resume');
    expect(pause().firstChild === shown).toBe(false);
  });

  it('keeps its buttons and the focus while an export reports its progress', () => {
    openPanel([item('a', 'running'), item('b', 'queued')]);
    const running = action('a', 'cancel')!;
    const queued = action('b', 'cancel')!;
    queued.focus();
    tell('export.progress', { id: 'a', progress: { ...PROGRESS, frame: 50 } });
    expect(action('a', 'cancel')).toBe(running);
    expect(action('b', 'cancel')).toBe(queued);
    expect(FakeElement.focused).toBe(queued);
    expect(rowOf('a').querySelector('.queue-item__detail')!.textContent).toContain('50 / 100');
    expect(rowOf('a').querySelector('.queue-item__bar')!.children[0]!.style.width).toBe('50%');
  });

  it('keeps the buttons of an export when the queue changes, which then act on its new place', () => {
    openPanel([
      item('a', 'running'),
      item('b', 'queued'),
      item('c', 'queued'),
      item('d', 'queued'),
    ]);
    expect(actions('b')).toEqual(['down', 'cancel']);
    expect(actions('d')).toEqual(['up', 'cancel']);
    const up = action('d', 'up')!;
    up.focus();
    // The export before it starts: it is the second of two that wait, not the third of three.
    tell('export.changed', {
      items: [
        item('a', 'done', { bytes: 1000 }),
        item('b', 'running'),
        item('c', 'queued'),
        item('d', 'queued'),
      ],
      paused: false,
    });
    expect(action('d', 'up')).toBe(up);
    expect(FakeElement.focused).toBe(up);
    up.click();
    expect(asked.at(-1)).toEqual(['export.move', { id: 'd', index: 0 }]);
    expect(actions('a')).toEqual(['play', 'show', 'remove']);
    expect(actions('b')).toEqual(['cancel']);
    expect(actions('c')).toEqual(['down', 'cancel']);
  });

  it('lists the exports in the order of the queue, and says so when there are none', () => {
    openPanel([item('a', 'queued'), item('b', 'queued')]);
    const ids = () =>
      allOf(FakeElement.body, '.queue-item').map((row) => row.getAttribute('data-export-id'));
    expect(ids()).toEqual(['a', 'b']);
    tell('export.changed', { items: [item('b', 'queued'), item('a', 'queued')], paused: false });
    expect(ids()).toEqual(['b', 'a']);
    tell('export.changed', { items: [item('a', 'queued')], paused: false });
    expect(ids()).toEqual(['a']);
    tell('export.changed', { items: [], paused: false });
    expect(ids()).toEqual([]);
    expect(FakeElement.body.querySelector('.queue-panel__empty')!.textContent).toMatch(
      /^No exports yet\./,
    );
  });

  it('shows the warnings and the loudness of a finished export, and neither where there are none', () => {
    openPanel([item('a', 'running')]);
    expect(rowOf('a').querySelector('[data-queue-warnings]')).toBeNull();
    expect(rowOf('a').querySelector('[data-queue-note]')).toBeNull();
    const warnings = ['One.', 'Two.'];
    const peakLimited = { reachedLufs: -15.2, targetLufs: -14 };
    tell('export.changed', {
      items: [item('a', 'done', { warnings, peakLimited })],
      paused: false,
    });
    expect(allOf(rowOf('a'), 'li').map((line) => line.textContent)).toEqual(warnings);
    expect(rowOf('a').querySelector('[data-queue-note]')!.textContent).toContain('-15.2 LUFS');
  });
});

describe('Play on a finished export', () => {
  const play = async (failure: object | null): Promise<unknown[]> => {
    openPanel([item('a', 'done', { bytes: 1000 }), item('b', 'failed')]);
    answer = async () =>
      failure === null ? { ok: true, value: null } : { ok: false, error: failure };
    expect(action('b', 'play')).toBeNull();
    expect(action('a', 'play')!.textContent).toBe('Play');
    action('a', 'play')!.click();
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked.at(-1)).toEqual(['export.playFile', { id: 'a' }]);
    return vi.mocked(showToast).mock.calls.map(([text, kind]) => [text, kind]);
  };

  it('asks for the export by its id and says nothing when the player opens', async () => {
    expect(await play(null)).toEqual([]);
  });

  it('says that the file is gone, or that nothing plays it, and no such thing for another failure', async () => {
    expect(await play({ code: 'NOT_FOUND', message: 'x' })).toEqual([
      ['The video file is not there any more.', 'error'],
    ]);
    vi.mocked(showToast).mockClear();
    expect(await play({ code: 'NO_PLAYER', message: 'x' })).toEqual([
      [
        'No program on this computer plays this file. Use Show in folder and open it from there.',
        'error',
      ],
    ]);
    vi.mocked(showToast).mockClear();
    expect(await play({ code: 'INTERNAL', message: 'x' })).toEqual([
      ['Something went wrong in the application.', 'error'],
    ]);
  });
});

describe('the mark of failed exports on the button', () => {
  let failures: QueueFailures;
  let panel: ReturnType<typeof createQueuePanel>;
  let button: FakeElement;

  /** The queue as the page hears of it: first who tells of failures, then the panel. */
  function hear(...states: ExportQueueItem[][]): void {
    for (const items of states) {
      failures.changed({ items, paused: false });
      tell('export.changed', { items, paused: false });
    }
  }
  const mark = (): string | null =>
    button.querySelector('.queue-button__failed')!.hidden ? null : button.getAttribute('data-tip');

  beforeEach(() => {
    failures = new QueueFailures();
    panel = createQueuePanel(failures);
    button = panel.button as unknown as FakeElement;
  });

  const two = [item('a', 'running'), item('b', 'queued')];

  it('stays until the queue is opened', () => {
    hear(two);
    expect(mark()).toBeNull();
    expect(button.getAttribute('data-tip')).toBe('Export queue');
    hear([item('a', 'failed'), item('b', 'running')]);
    expect(mark()).toBe('Export queue · 1 failed');
    expect(button.getAttribute('aria-label')).toBe('Export queue · 1 failed');
    hear([item('a', 'failed'), item('b', 'failed')]);
    expect(mark()).toBe('Export queue · 2 failed');
    button.click();
    expect(mark()).toBeNull();
    button.click();
    expect(mark()).toBeNull();
  });

  it('waits for the application to be in front when the queue is open', () => {
    hear(two);
    button.click();
    focused = false;
    hear([item('a', 'failed'), item('b', 'running')]);
    expect(mark()).toBe('Export queue · 1 failed');
    focused = true;
    onWindow.get('focus')!();
    expect(mark()).toBeNull();
    hear([item('a', 'failed'), item('b', 'failed')]);
    expect(mark()).toBeNull();
  });

  it('goes over to the panel of the next screen', () => {
    hear(two, [item('a', 'failed'), item('b', 'running')]);
    panel.dispose();
    button = createQueuePanel(failures).button as unknown as FakeElement;
    expect(mark()).toBe('Export queue · 1 failed');
  });

  it('is what Show of the notice leads to: the queue, open at the failed export', () => {
    let uncovered = 0;
    failures.uncover = () => uncovered++;
    hear(two, [item('a', 'failed'), item('b', 'running')]);
    const { action: show } = vi.mocked(showToast).mock.lastCall![2]!;
    expect(show!.label).toBe('Show');
    show!.run();
    expect(uncovered).toBe(1);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(rowOf('a').revealed).toBe(1);
    expect(rowOf('b').revealed).toBe(0);
    expect(mark()).toBeNull();
  });
});

describe('a queue that cannot be saved', () => {
  it('is told, with what to do', async () => {
    answer = async () => ({ ok: true, value: { items: [], paused: false, unsaved: true } });
    createQueuePanel(new QueueFailures());
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      'The file of the export queue could not be used, so it was left as it is. What you export now is made, but the queue is not kept when the app closes. Close programs that may have the file open, then start the app again.',
      'warning',
      { inPage: true, durationMs: 8000 },
    );
  });
});

describe('a queue a newer version wrote', () => {
  it('is told, with the name it was kept under', async () => {
    const newerQueueFile = 'export-queue.json.newer';
    answer = async () => ({ ok: true, value: { items: [], paused: false, newerQueueFile } });
    createQueuePanel(new QueueFailures());
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      'The export queue has exports made by a newer version of osu-replay-director. Update the app to make them; the list was kept as export-queue.json.newer.',
      'warning',
      { inPage: true, durationMs: 8000 },
    );
  });
});

describe('a queue with exports that cannot be read', () => {
  it.each([
    [1, '1 export in the queue could not be read and was left out. It is kept'],
    [2, '2 exports in the queue could not be read and were left out. They are kept'],
  ])('says how many (%i) and where they are', async (count, start) => {
    const unreadableJobs = { count, file: 'export-queue.json.unreadable' };
    answer = async () => ({ ok: true, value: { items: [], paused: false, unreadableJobs } });
    createQueuePanel(new QueueFailures());
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      `${start} in export-queue.json.unreadable in the app’s settings folder.`,
      'warning',
      { inPage: true, durationMs: 8000 },
    );
  });
});

describe('a queue whose file is damaged', () => {
  it('is told, with the name the file is kept under', async () => {
    const damagedQueueFile = 'export-queue.json.damaged';
    answer = async () => ({ ok: true, value: { items: [], paused: false, damagedQueueFile } });
    createQueuePanel(new QueueFailures());
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      'The export queue could not be read, so its exports were left out. Its file is kept as export-queue.json.damaged in the app’s settings folder.',
      'warning',
      { inPage: true, durationMs: 8000 },
    );
  });
});
