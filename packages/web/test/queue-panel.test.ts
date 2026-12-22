/**
 * The export queue panel while its exports run: an update changes the rows in place, so that the
 * button under a press or with the focus stays the same element, and does what its row says then.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportProgress, ExportQueueItem, ExportState } from '@ord/core';
import { createQueuePanel } from '../src/export-ui/queue-panel.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const showToast = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/toast.ts', () => ({ showToast }));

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
/** What `export.queue` answers; null: nothing. */
let answer: object | null;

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
  answer = null;
  tell = (name, payload) => listeners.get(name)!(payload);
  vi.stubGlobal('window', {
    innerWidth: 1000,
    addEventListener: () => {},
    ord: {
      on: (name: string, listener: (payload: unknown) => void) => {
        listeners.set(name, listener);
        return () => {};
      },
      invoke: (name: string, request: unknown) => {
        asked.push([name, request]);
        if (name === 'export.queue' && answer !== null) {
          return Promise.resolve({ ok: true, value: answer });
        }
        return new Promise(() => {});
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
    expect(actions('a')).toEqual(['show', 'remove']);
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

describe('a queue that cannot be saved', () => {
  it('is told, with what to do', async () => {
    answer = { items: [], paused: false, unsaved: true };
    createQueuePanel();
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
    answer = { items: [], paused: false, newerQueueFile: 'export-queue.json.newer' };
    createQueuePanel();
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      'The export queue has exports made by a newer version of osu-replay-director. Update the app to make them; the list was kept as export-queue.json.newer.',
      'warning',
      { inPage: true, durationMs: 8000 },
    );
  });
});
