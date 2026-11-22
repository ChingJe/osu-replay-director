import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScrollerWidth } from '../src/studio/timeline/scroller-width.ts';

/** A scroller whose width reads are counted. */
function scroller(width: number) {
  const state = { width, reads: 0 };
  const element = {
    get clientWidth() {
      state.reads++;
      return state.width;
    },
  } as unknown as HTMLElement;
  return { element, state };
}

/** The observers the code under test made, to report sizes by hand. */
function stubObserver() {
  const made: { callback: () => void; observed: unknown[]; disconnected: boolean }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly entry = { callback: () => {}, observed: [] as unknown[], disconnected: false };
      constructor(callback: () => void) {
        this.entry.callback = callback;
        made.push(this.entry);
      }
      observe(target: unknown) {
        this.entry.observed.push(target);
      }
      disconnect() {
        this.entry.disconnected = true;
      }
    },
  );
  return made;
}

afterEach(() => vi.unstubAllGlobals());

describe('the width of the timeline’s scroller', () => {
  it('reads the element until the observer has reported, then not again however often it is asked', () => {
    const made = stubObserver();
    const { element, state } = scroller(900);
    const width = new ScrollerWidth(element, new AbortController().signal);
    expect(made[0]!.observed).toEqual([element]);
    expect(width.value).toBe(900);
    const before = state.reads;
    made[0]!.callback();
    expect(state.reads).toBe(before + 1);
    // A drag asks after every pointer move: no layout is forced for it.
    for (let move = 0; move < 500; move++) expect(width.value).toBe(900);
    expect(state.reads).toBe(before + 1);
  });

  it('follows the observer when the lanes are resized, hidden and shown again', () => {
    const made = stubObserver();
    const { element, state } = scroller(900);
    const width = new ScrollerWidth(element, new AbortController().signal);
    made[0]!.callback();
    state.width = 1200;
    expect(width.value).toBe(900);
    made[0]!.callback();
    expect(width.value).toBe(1200);
    state.width = 0;
    made[0]!.callback();
    expect(width.value).toBe(0);
  });

  it('stops observing when the timeline is destroyed', () => {
    const made = stubObserver();
    const end = new AbortController();
    new ScrollerWidth(scroller(900).element, end.signal);
    expect(made[0]!.disconnected).toBe(false);
    end.abort();
    expect(made[0]!.disconnected).toBe(true);
  });

  it('reads the element each time where there is no observer', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { element, state } = scroller(700);
    const width = new ScrollerWidth(element, new AbortController().signal);
    expect(width.value).toBe(700);
    state.width = 710;
    expect(width.value).toBe(710);
  });
});
