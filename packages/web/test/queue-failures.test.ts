/** What is said in the application of failed exports: the sentences, and the one notice. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportQueueItem, ExportState } from '@ord/core';
import { NOTHING_FAILED, watchFailures } from '../src/export-ui/failure-model.ts';
import { QueueFailures } from '../src/export-ui/queue-failures.ts';
import { showToast } from '../src/ui/toast.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const WHY = 'The disk is full.';

/** The list written as `a:done b:failed`. */
function list(text: string): ExportQueueItem[] {
  return text.split(' ').map((word) => {
    const [id, state] = word.split(':');
    const error = state === 'failed' ? WHY : null;
    return { id, title: `Song ${id}`, state: state as ExportState, error, progress: null };
  }) as unknown as ExportQueueItem[];
}

/** The sentence after each of `states`; `seen` stands for a look at the queue. */
function said(...states: string[]): (string | null)[] {
  let watch = NOTHING_FAILED;
  const sentences: (string | null)[] = [];
  for (const state of states) {
    if (state === 'seen') {
      watch = { ...watch, unseen: new Set() };
      continue;
    }
    const next = watchFailures(watch, list(state));
    watch = next.watch;
    sentences.push(next.notice?.text ?? null);
  }
  return sentences;
}

describe('the sentence about failed exports', () => {
  it('names the export and says why', () => {
    expect(said('a:running', 'a:failed')).toEqual([null, `“Song a” was not exported: ${WHY}`]);
  });

  it('is none for a queue that ends without a failure, or with a cancelled export', () => {
    expect(said('a:running b:queued', 'a:done b:running', 'a:done b:done').at(-1)).toBeNull();
    expect(said('a:running', 'a:cancelled').at(-1)).toBeNull();
  });

  it('sums up when the queue is done', () => {
    expect(
      said(
        'a:running b:queued c:queued d:queued',
        'a:done b:running c:queued d:queued',
        'a:done b:failed c:running d:queued',
        'a:done b:failed c:done d:running',
        'a:done b:failed c:done d:done',
      ),
    ).toEqual([
      null,
      null,
      `“Song b” was not exported: ${WHY}`,
      null,
      `3 of 4 videos exported. “Song b” was not: ${WHY}`,
    ]);
    expect(said('a:running b:queued', 'a:failed b:running', 'a:failed b:failed').at(-1)).toBe(
      '0 of 2 videos exported. 2 were not.',
    );
  });

  it('leaves cancelled exports out of the sum', () => {
    expect(
      said('a:running b:queued c:queued', 'a:failed b:running c:cancelled', 'a:failed b:done').at(
        -1,
      ),
    ).toBe(`1 of 2 videos exported. “Song a” was not: ${WHY}`);
  });

  it('says nothing more once every failed one was looked at', () => {
    const start = ['a:running b:queued', 'a:failed b:running', 'seen'];
    expect(said(...start, 'a:failed b:done').at(-1)).toBeNull();
    expect(said(...start, 'a:failed b:failed').at(-1)).toBe('0 of 2 videos exported. 2 were not.');
    expect(
      said('a:running b:queued', 'a:failed b:running', 'b:running', 'b:done').at(-1),
    ).toBeNull();
  });

  it('leads to the first failed one that was not looked at and is still in the list', () => {
    let watch = NOTHING_FAILED;
    const leadsTo = (state: string): string | undefined => {
      const next = watchFailures(watch, list(state));
      watch = next.watch;
      return next.notice?.id;
    };
    leadsTo('a:running b:queued c:queued d:queued');
    expect(leadsTo('a:failed b:running c:queued d:queued')).toBe('a');
    watch = { ...watch, unseen: new Set() };
    expect(leadsTo('a:failed b:failed c:running d:queued')).toBe('b');
    expect(leadsTo('b:failed c:failed d:running')).toBe('c');
    expect(leadsTo('b:failed c:failed d:done')).toBe('b');
    watch = NOTHING_FAILED;
    leadsTo('a:running b:queued c:queued');
    leadsTo('a:failed b:running c:queued');
    leadsTo('a:failed b:failed c:running');
    expect(leadsTo('b:failed c:done')).toBe('b');
  });

  it('says nothing of what had failed before the page was there', () => {
    expect(said('a:failed b:queued', 'a:failed b:running', 'a:failed b:done')).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('the notice', () => {
  let focused: boolean;
  let onWindow: Map<string, Set<() => void>>;
  const shown = (): string[] =>
    allOf(FakeElement.body, '.toast:not(.is-leaving) .msg').map((text) => text.textContent);
  const toFront = (on: boolean): void => {
    focused = on;
    for (const listener of onWindow.get(on ? 'focus' : 'blur') ?? []) listener();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    installFakeDom();
    focused = true;
    onWindow = new Map();
    Object.assign(document, { hasFocus: () => focused });
    vi.stubGlobal('window', {
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
      addEventListener: (
        type: string,
        listener: () => void,
        { signal }: { signal?: AbortSignal } = {},
      ) => {
        const all = onWindow.get(type) ?? new Set();
        onWindow.set(type, all.add(listener));
        signal?.addEventListener('abort', () => all.delete(listener));
      },
    });
  });
  afterEach(() => {
    for (const toast of allOf(FakeElement.body, '.toast')) toast.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** Fails the first of two exports, then the second. */
  function failures(): { first(): void; second(): void } {
    const all = new QueueFailures();
    const hear = (text: string): void => all.changed({ items: list(text), paused: false });
    hear('a:running b:queued');
    return {
      first: () => hear('a:failed b:running'),
      second: () => hear('a:failed b:failed'),
    };
  }

  it('stays for 8 seconds that count only while the application is in front', () => {
    const { first } = failures();
    toFront(false);
    first();
    vi.advanceTimersByTime(60_000);
    expect(shown()).toEqual([`“Song a” was not exported: ${WHY}`]);
    toFront(true);
    vi.advanceTimersByTime(5000);
    toFront(false);
    vi.advanceTimersByTime(60_000);
    toFront(true);
    vi.advanceTimersByTime(2900);
    expect(shown()).toHaveLength(1);
    vi.advanceTimersByTime(200);
    expect(shown()).toEqual([]);
    expect([...onWindow.values()].every((listeners) => listeners.size === 0)).toBe(true);
  });

  it('waits under the pointer, although the application comes to the front meanwhile', () => {
    const { first } = failures();
    toFront(false);
    first();
    const toast = allOf(FakeElement.body, '.toast')[0]!;
    Object.assign(toast.querySelector('.msg')!, { scrollWidth: 1, clientWidth: 1 });
    toast.dispatch('pointerenter');
    toFront(true);
    vi.advanceTimersByTime(60_000);
    expect(shown()).toHaveLength(1);
    toast.dispatch('pointerleave');
    vi.advanceTimersByTime(8100);
    expect(shown()).toEqual([]);
  });

  it('is one, rewritten by the next failure', () => {
    const { first, second } = failures();
    first();
    vi.advanceTimersByTime(7000);
    second();
    expect(allOf(FakeElement.body, '.toast')).toHaveLength(1);
    vi.advanceTimersByTime(7900);
    expect(shown()).toEqual(['0 of 2 videos exported. 2 were not.']);
    vi.advanceTimersByTime(200);
    expect(shown()).toEqual([]);
  });

  it('is given for an export that was running when the page asked for the queue', () => {
    const all = new QueueFailures();
    all.begin({ items: list('a:failed b:running'), paused: false });
    expect(shown()).toEqual([]);
    expect(all.unseen).toBe(0);
    all.changed({ items: list('a:failed b:failed'), paused: false });
    expect(shown()).toEqual([`“Song b” was not exported: ${WHY}`]);
    expect(all.unseen).toBe(1);
  });

  it('is not given again when the answer comes after a change that is newer', () => {
    const all = new QueueFailures();
    all.changed({ items: list('a:running'), paused: false });
    all.changed({ items: list('a:failed'), paused: false });
    all.lookedAt();
    all.begin({ items: list('a:running'), paused: false });
    all.changed({ items: list('a:failed'), paused: false });
    expect(all.unseen).toBe(0);
  });

  it('leaves the time of the other toasts as it was', () => {
    focused = false;
    showToast('Copied.');
    vi.advanceTimersByTime(4100);
    expect(shown()).toEqual([]);
  });
});
