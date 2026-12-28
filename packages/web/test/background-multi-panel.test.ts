/** Dim, Blur and Follow cursor of several background clips, and Dim with storyboard clips. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipPlaces } from '@ord/core/edit';
import type { BackgroundClip, VideoClip } from '@ord/core/edit';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { multiPanel } from '../src/studio/panel/selection-panels.ts';
import { clipPanel } from '../src/studio/panel/clip-panel.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import type { ScrubConfig } from '../src/ui/number-scrub.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

const drags = new Map<unknown, ScrubConfig>();
vi.mock('../src/ui/number-scrub.ts', async (original) => ({
  ...(await original<typeof import('../src/ui/number-scrub.ts')>()),
  attachScrub: (input: unknown, config: ScrubConfig) => drags.set(input, config),
}));

beforeEach(() => {
  drags.clear();
  installFakeDom();
  const create = document.createElement;
  document.createElement = ((tag: string) => {
    const made = create(tag) as unknown as FakeElement;
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  vi.stubGlobal('window', { addEventListener: () => {}, innerWidth: 1280, innerHeight: 720 });
});
afterEach(() => vi.unstubAllGlobals());

/** A project with three backgrounds that differ in `dim` and `follow`, and a storyboard. */
function stateWithStoryboard(): StudioState {
  const project = wholeProject();
  const picture = {
    start: 0,
    disabled: false,
    name: null,
    fadeInMs: 0,
    fadeOutMs: 0,
    duration: 1000,
  };
  const whole = project.timeline.video
    .flatMap((track) => track.clips)
    .find((clip): clip is BackgroundClip => clip.kind === 'background')!;
  const backgrounds: BackgroundClip[] = [0.1, 0.2, 0.3].map((dim, at) => ({
    ...whole,
    ...picture,
    id: `b${at + 1}`,
    start: at * 1000,
    dim,
    blur: 0,
  }));
  const storyboard: VideoClip[] = [1, 2].map((n) => ({
    ...picture,
    id: `s${n}`,
    kind: 'storyboard',
    start: n * 1000,
    inPoint: 0,
    dim: 0.4,
    frame: 'beatmap',
    transform: whole.transform,
  }));
  const track = project.timeline.video[0]!;
  project.timeline.video.push(
    { ...track, id: 'backgrounds', clips: backgrounds, transitions: [] },
    { ...track, id: 'storyboards', clips: storyboard, transitions: [] },
  );
  project.timeline.audio.push({
    ...project.timeline.audio[0]!,
    id: 'story-sounds',
    clips: [
      {
        ...picture,
        id: 'sound',
        kind: 'storyboardAudio',
        gainDb: 0,
        volume: [],
        inPoint: 0,
        skinId: 'builtin:classic',
      },
    ],
  });
  return newState(project);
}

function panelOf(state: StudioState, ids: string[], panel = multiPanel): FakeElement[] {
  state.select({ clips: ids });
  const ctx = {
    state,
    playhead: 0,
    frameMs: 10,
    facts: { first: {}, others: [] },
    boxes: new Map(),
    sceneData: null,
    replayMods: [],
    drawnMods: [],
    websiteLine: () => null,
    refreshFiles: () => {},
    files: {},
    styleFolds: { isOpen: () => false, setOpen: () => {}, isFolded: () => false },
    keys: { selection: null, curve: { update: () => {}, element: document.createElement('div') } },
  } as unknown as PanelContext;
  const rows = panel(ctx, ids) as unknown as FakeElement[];
  // A field that is not in the page commits nothing.
  for (const row of rows) document.body.append(row as unknown as Node);
  return rows;
}

const fieldOf = (rows: FakeElement[], name: string): FakeElement | undefined =>
  rows.flatMap((row) => allOf(row, `[data-field="${name}"]`))[0];

const rowOf = (rows: FakeElement[], prop: string): FakeElement =>
  rows.flatMap((row) => allOf(row, `[data-prop="${prop}"]`))[0]!;

function type(rows: FakeElement[], name: string, value: number): void {
  const field = fieldOf(rows, name)!;
  Object.assign(field, { value: String(value), valueAsNumber: value });
  field.dispatch('change');
}

const clipsOf = (state: StudioState, ids: string[]) =>
  ids.map((id) => clipPlaces(state.timeline).get(id)!.clip as BackgroundClip);

describe('several background clips selected', () => {
  it('shows a value they share, and Mixed for one they differ in', () => {
    const rows = panelOf(stateWithStoryboard(), ['b1', 'b2']);
    expect(fieldOf(rows, 'background-dim')!.getAttribute('value')).toBe('');
    expect(rowOf(rows, 'dim').dataset.mixed).toBe('true');
    expect((fieldOf(rows, 'background-dim') as unknown as HTMLInputElement).placeholder).toBe(
      'Mixed',
    );
    expect(fieldOf(rows, 'background-blur')!.getAttribute('value')).toBe('0');
    expect(rowOf(rows, 'blur').dataset.mixed).toBeUndefined();
    expect(fieldOf(rows, 'background-follow')!.getAttribute('value')).toBe('0');
  });

  it.each([
    ['background-dim', 40, { dim: 0.4 }],
    ['background-blur', 12, { blur: 12 }],
    ['background-follow', 5, { follow: 0.05 }],
  ])('sets %s of the selected ones only, in one step', (name, typed, expected) => {
    const state = stateWithStoryboard();
    const before = state.timeline;
    type(panelOf(state, ['b1', 'b2']), name, typed);
    const [first, second, third] = clipsOf(state, ['b1', 'b2', 'b3']);
    expect(first).toMatchObject(expected);
    expect(second).toMatchObject(expected);
    expect(third).toEqual(before.video.at(-2)!.clips[2]);
    expect(state.selected.clips).toEqual(['b1', 'b2']);
    state.undo();
    expect(state.timeline).toEqual(before);
  });

  it('says Mixed for each of the three rows, and only of what differs', () => {
    const state = stateWithStoryboard();
    type(panelOf(state, ['b1']), 'background-blur', 8);
    type(panelOf(state, ['b1']), 'background-follow', 4);
    const rows = panelOf(state, ['b1', 'b2']);
    for (const prop of ['dim', 'blur', 'follow']) {
      expect(rowOf(rows, prop).dataset.mixed, prop).toBe('true');
    }
  });

  it.each([
    ['background-dim', [30, 50], { dim: 0.5 }],
    ['background-blur', [6, 14], { blur: 14 }],
    ['background-follow', [2, 7], { follow: 0.07 }],
  ])('drags %s of the selected ones only, in one step', (name, [through, last], expected) => {
    const state = stateWithStoryboard();
    const before = state.timeline;
    const drag = drags.get(fieldOf(panelOf(state, ['b1', 'b2']), name))!;
    drag.live!(through!);
    drag.live!(last!);
    expect(clipsOf(state, ['b1', 'b2'])).toMatchObject([expected, expected]);
    drag.end!(last!);
    // Drops an edit still in progress: what a finished drag set stays.
    state.cancel();
    expect(clipsOf(state, ['b1', 'b2'])).toMatchObject([expected, expected]);
    expect(clipsOf(state, ['b3'])[0]).toEqual(before.video.at(-2)!.clips[2]);
    state.undo();
    expect(state.timeline).toEqual(before);
  });

  it('puts every one back when a drag is taken back', () => {
    const state = stateWithStoryboard();
    const before = state.timeline;
    const drag = drags.get(fieldOf(panelOf(state, ['b1', 'b2']), 'background-dim'))!;
    drag.live!(90);
    drag.cancel!(0);
    expect(state.timeline).toEqual(before);
  });

  it('keeps the selection when one picture and a sound are selected', () => {
    const state = stateWithStoryboard();
    type(panelOf(state, ['s1', 'sound']), 'storyboard-dim', 25);
    expect(clipsOf(state, ['s1'])[0]!.dim).toBe(0.25);
    expect(state.selected.clips).toEqual(['s1', 'sound']);
  });

  it('has Dim for one storyboard clip alone', () => {
    const state = stateWithStoryboard();
    const rows = panelOf(state, ['s1'], (ctx, ids) => clipPanel(ctx, ids[0]!));
    expect(fieldOf(rows, 'storyboard-dim')!.getAttribute('value')).toBe('40');
    type(rows, 'storyboard-dim', 15);
    expect(clipsOf(state, ['s1', 's2']).map((clip) => clip.dim)).toEqual([0.15, 0.4]);
  });

  it('shares Dim with storyboard clips, and nothing else', () => {
    const state = stateWithStoryboard();
    const rows = panelOf(state, ['b1', 's1']);
    expect(fieldOf(rows, 'background-blur')).toBeUndefined();
    expect(fieldOf(rows, 'background-follow')).toBeUndefined();
    type(rows, 'background-dim', 60);
    expect(clipsOf(state, ['b1', 's1']).map((clip) => clip.dim)).toEqual([0.6, 0.6]);
    expect(clipsOf(state, ['b2', 's2']).map((clip) => clip.dim)).toEqual([0.2, 0.4]);
  });

  it('gives storyboard clips the Dim row beside the sounds selected with them', () => {
    const state = stateWithStoryboard();
    const rows = panelOf(state, ['s1', 's2', 'sound']);
    expect(fieldOf(rows, 'storyboard-dim')!.getAttribute('value')).toBe('40');
    type(rows, 'storyboard-dim', 10);
    expect(clipsOf(state, ['s1', 's2']).map((clip) => clip.dim)).toEqual([0.1, 0.1]);
  });

  it('has no such rows when a clip of another kind is selected with them', () => {
    const state = stateWithStoryboard();
    const sound = state.timeline.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'gameplayAudio')!;
    const rows = panelOf(state, ['b1', 'b2', sound.id]);
    expect(fieldOf(rows, 'background-dim')).toBeUndefined();
    expect(fieldOf(rows, 'storyboard-dim')).toBeUndefined();
  });
});
