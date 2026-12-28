/**
 * The inspector's rows for what a clip shows of the play: the source, where in the replay it
 * starts (typed, by the arrow keys, matched to the play) and the “Final result” tag, of one clip
 * and of several, and that a change reaches the clips selected and no other.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onePlay } from '@ord/core/edit';
import type { ElementClip, PlayFacts, SceneClip } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { sourceRows } from '../src/studio/panel/clip-replay.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { readTime } from '../src/ui/time-format.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const FRAME_MS = 20;

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const clipsOf = (state: StudioState) => state.timeline.video.flatMap((track) => track.clips);
const card = (state: StudioState): SceneClip =>
  clipsOf(state).find(
    (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results',
  )!;
const element = (state: StudioState, type: string): ElementClip =>
  clipsOf(state).find(
    (clip): clip is ElementClip => clip.kind === 'element' && clip.type === type,
  )!;

const contextOf = (state: StudioState): PanelContext =>
  ({
    state,
    frameMs: FRAME_MS,
    facts: onePlay({
      play: state.timeline.playExtent,
      decidedAt: state.timeline.playExtent.end,
    } as PlayFacts),
  }) as unknown as PanelContext;

/** The rows for the clips `pick` names now, on the page. */
function rowsOf(state: StudioState, pick: (state: StudioState) => (SceneClip | ElementClip)[]) {
  const rows = sourceRows(contextOf(state), pick(state));
  document.body.replaceChildren(...rows);
  const find = <T extends HTMLElement>(selector: string): T | null =>
    document.body.querySelector<T>(selector);
  // As a page does, which the made-up one does not: a field starts with the text it is made with.
  const input = find<HTMLInputElement>('[data-field="replay-start"]');
  if (input !== null) input.value = input.getAttribute('value') ?? '';
  return {
    field: () => input!,
    match: () => find<HTMLButtonElement>('[data-studio="match-play"]')!,
    tag: () => find<HTMLButtonElement>('[data-switch="final-tag"]'),
    label: (prop: string) => find(`[data-prop="${prop}"] .studio-row__label`)?.textContent,
    row: (prop: string) => find(`[data-prop="${prop}"]`),
    note: () => rows.find((row) => row.className.includes('studio-note'))?.textContent ?? null,
  };
}

const show = (state: StudioState, clips: readonly string[], source: 'replay' | 'result') =>
  state.edit({ op: 'setReplay', clips: [...clips], patch: { source } });

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent({ type: 'change' } as Event);
}

/** Presses `key`: the made-up page passes no key on, so the listeners are called here. */
function press(input: HTMLInputElement, key: string, shiftKey = false): void {
  const event = { type: 'keydown', key, shiftKey, preventDefault() {}, stopPropagation() {} };
  const { listeners } = input as unknown as FakeElement;
  for (const listener of listeners.get('keydown') ?? []) listener(event as never);
}

beforeEach(() => {
  installFakeDom();
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a time typed', () => {
  it.each([
    ['0:03.5', 3500],
    ['3.5', 3500],
    ['3,5 s', 3500],
    ['1:02:03.25', 3_723_250],
    ['-0:01.5', -1500],
    ['90', 90_000],
    ['', null],
    ['soon', null],
    ['1:2:3:4', null],
  ])('%s', (typed, ms) => {
    expect(readTime(typed)).toBe(ms);
  });
});

describe('the source of a results card', () => {
  const one = (state: StudioState) => [card(state)];

  it('has a start only while it counts on with the replay, and the tag only while it does not', () => {
    const state = newState(project());
    let rows = rowsOf(state, one);
    expect(rows.row('replayIn')).not.toBeNull();
    expect(rows.tag()).toBeNull();
    show(state, [card(state).id], 'result');
    rows = rowsOf(state, one);
    expect(rows.row('replayIn')).toBeNull();
    expect(rows.tag()).not.toBeNull();
    expect(rows.label('finalTag')).toBe('Final result');
  });

  it('starts where it is typed, held within the replay, and stays for a text that is no time', () => {
    const state = newState(project());
    show(state, [card(state).id], 'replay');
    type(rowsOf(state, one).field(), '0:03.5');
    expect(card(state).replay?.inPoint).toBe(3500);
    const { field, note } = rowsOf(state, one);
    expect(field().value).toBe('0:03.50');
    expect(note()).toMatch(/^Shows 0:03\.5 – .* of the replay, .* s behind the play under it$/);
    type(field(), 'soon');
    expect([field().value, card(state).replay?.inPoint]).toEqual(['0:03.50', 3500]);
    type(rowsOf(state, one).field(), '99:00:00');
    expect(card(state).replay?.inPoint).toBe(state.timeline.playExtent.end);
  });

  it('moves by frames with the arrow keys, ten with Shift, a run of them one step', () => {
    const state = newState(project());
    show(state, [card(state).id], 'replay');
    type(rowsOf(state, one).field(), '3.5');
    press(rowsOf(state, one).field(), 'ArrowUp');
    // The panel is drawn again between two keys.
    press(rowsOf(state, one).field(), 'ArrowUp', true);
    press(rowsOf(state, one).field(), 'ArrowDown');
    const moved = 3500 + 10 * FRAME_MS * state.timeline.clockRate;
    expect(card(state).replay?.inPoint).toBeCloseTo(moved, 6);
    vi.runAllTimers();
    expect(card(state).replay?.inPoint).toBeCloseTo(moved, 6);
    state.undo();
    expect(card(state).replay?.inPoint).toBe(3500);
  });

  it('matches the play once: then the button is off and says why', () => {
    const state = newState(project());
    show(state, [card(state).id], 'replay');
    const inStep = card(state).replay!.inPoint;
    expect(rowsOf(state, one).match().getAttribute('aria-disabled')).toBe('true');
    expect(rowsOf(state, one).match().dataset.tip).toBe(
      'Already in step with the play under the card',
    );
    type(rowsOf(state, one).field(), '3.5');
    const { match } = rowsOf(state, one);
    expect(match().getAttribute('aria-disabled')).toBeNull();
    match().click();
    expect(card(state).replay?.inPoint).toBe(inStep);
  });

  it('can match a card less than half a frame off, which reads a playback of its own', () => {
    const state = newState(project());
    const { id } = card(state);
    show(state, [id], 'replay');
    const inStep = card(state).replay!.inPoint;
    const startsAt = inStep - 0.3 * FRAME_MS;
    state.edit({ op: 'setReplay', clips: [id], patch: { startsAt } });
    const { match, note } = rowsOf(state, one);
    expect(note()).toMatch(/of the replay$/);
    expect(match().getAttribute('aria-disabled')).toBeNull();
    match().click();
    expect(card(state).replay?.inPoint).toBe(inStep);
    expect(rowsOf(state, one).match().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the source of a HUD element', () => {
  it('says nothing of a card in its tips', () => {
    const state = newState(project());
    const { id } = element(state, 'pp');
    show(state, [id], 'replay');
    const tips = () => {
      rowsOf(state, () => [element(state, 'pp')]);
      return [...document.body.querySelectorAll<HTMLElement>('[data-tip]')]
        .map((item) => item.dataset.tip!)
        .filter((tip) => tip.includes(' '));
    };
    expect(tips()).toEqual([
      'Result: the whole play. Replay: counts on with the play under the clip.',
      'Already in step with the play under the clip',
    ]);
  });
});

describe('several clips', () => {
  const both = (state: StudioState) => [element(state, 'pp'), card(state)];

  it('say Mixed where they differ, and change together in one step', () => {
    const state = newState(project());
    const others = () =>
      JSON.stringify(
        clipsOf(state).filter((clip) => !both(state).some(({ id }) => id === clip.id)),
      );
    const before = others();
    const ids = both(state).map(({ id }) => id);
    show(state, ids, 'replay');
    state.edit({ op: 'setReplay', clips: [ids[0]!], patch: { startsAt: 2000 } });
    state.edit({ op: 'setReplay', clips: [ids[1]!], patch: { startsAt: 4000 } });
    const { field } = rowsOf(state, both);
    expect([field().value, field().getAttribute('placeholder')]).toEqual(['', 'Mixed']);
    type(field(), '6');
    expect(both(state).map((clip) => clip.replay?.inPoint)).toEqual([6000, 6000]);
    expect(others()).toBe(before);
    state.undo();
    expect(both(state).map((clip) => clip.replay?.inPoint)).toEqual([2000, 4000]);
  });
});
