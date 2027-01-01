/** The inspector in a project of two plays: whose play a clip reads, and the two sides. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import { clipPlaces, hasOptionsToReset, linkOf, playOf } from '@ord/core/edit';
import type { AudioClip, EditTimeline, VideoClip } from '@ord/core/edit';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo, twoPlays } from '../../core/test/two-plays-fixtures.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { STYLE_CONTEXT, loadProject, newState } from './project-fixtures.ts';

interface Picker {
  readonly label: string;
  readonly value: string | null;
  readonly options: { value: string; label: string }[];
  readonly element: FakeElement;
  onChange(value: string): void;
}
let asked = 0;
const pickers = vi.hoisted(() => [] as unknown[]) as Picker[];
vi.mock('../src/ui/select.ts', () => ({
  Select: class {
    readonly element = document.createElement('div');
    constructor(config: Omit<Picker, 'element'>) {
      pickers.push({ ...config, element: this.element as unknown as FakeElement });
    }
    setOptions(): void {}
    setValue(): void {}
  },
}));
vi.mock('../src/ui/slider.ts', () => ({ slider: () => document.createElement('div') }));
vi.mock('../src/ipc.ts', () => ({ call: () => Promise.resolve([]) }));

const { RowSelection } = await import('../src/studio/panel/row-selection.ts');
const { RowsListCache } = await import('../src/studio/panel/rows-list-cache.ts');
const { multiPanel } = await import('../src/studio/panel/selection-panels.ts');
const { clipPanel } = await import('../src/studio/panel/clip-panel.ts');
const { projectPanel } = await import('../src/studio/panel/project-panel.ts');

beforeEach(() => {
  pickers.length = 0;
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

const PASSED = facts({});
const FAILED = facts({ end: 40_000, failTime: 40_000 });
const NEON = 'builtin:neon';
const LEFT_PLAY = BUILTIN_STYLES.get('builtin:comparison.arc')!.options.find(
  ({ key }) => key === 'left-play',
)!;
const NAMES = [
  { play: 1, name: 'Ostrelle · HD' },
  { play: 2, name: 'Marlowick · HR' },
] as const;

function studio(input: Parameters<typeof newVideo>[2] = {}): StudioState {
  const timeline = newVideo(FAILED, PASSED, input);
  const project: StudioProject = { ...loadProject('k', builtinSceneLooks()), timeline };
  return new StudioState(project, () => ({
    ...STYLE_CONTEXT,
    facts: twoPlays(FAILED, PASSED),
    frameMs: 20,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  }));
}

function contextOf(state: StudioState): PanelContext {
  return {
    state,
    seed: { look: {} },
    playhead: 0,
    frameMs: 10,
    facts: twoPlays(FAILED, PASSED),
    boxes: new Map(),
    sceneData: null,
    replayMods: [],
    drawnMods: [],
    modsDraft: { clear: () => {} },
    boardOrder: () => null,
    drawnRows: () => null,
    wantScenes: () => {},
    scenesLoad: () => ({ state: 'loading' }),
    sceneDataFor: () => null,
    boardsVersion: 0,
    unsetScoresFrom: 'website',
    monthYear: { yearFor: () => 2026 },
    rowPictures: { key: null, play: { userId: null, name: '' }, avatarUrl: () => null },
    boardRows: () => null,
    newRow: () => null,
    playEndPlace: () => null,
    rowSelection: new RowSelection(),
    rowsList: new RowsListCache(),
    playNames: state.timeline.others === undefined ? NAMES.slice(0, 1) : NAMES,
    opponent: { name: 'Marlowick', change: () => void asked++ },
    websiteLine: () => null,
    videoSections: () => [],
    undrawnLine: () => null,
    refreshFiles: () => {},
    openMixer: () => {},
    keeper: { on: false, available: false, loading: false, busy: null, dataOf: null },
    files: {},
    styleFolds: { isOpen: () => false, setOpen: () => {}, isFolded: () => false },
    keys: { selection: null, curve: { update: () => {}, element: document.createElement('div') } },
  } as unknown as PanelContext;
}

/** The rows for the clips `ids` (none: the project's), and the pickers in them. */
function panel(state: StudioState, ids: string[] = [], selected = ids) {
  state.select({ clips: selected });
  pickers.length = 0;
  const ctx = contextOf(state);
  const rows = (ids.length === 0
    ? projectPanel(ctx)
    : ids.length === 1
      ? clipPanel(ctx, ids[0]!)
      : multiPanel(ctx, ids)) as unknown as FakeElement[];
  const all = (selector: string) => rows.flatMap((row) => allOf(row, selector));
  return {
    all,
    text: rows.map((row) => row.textContent).join('\n'),
    row: (prop: string) => all(`[data-prop="${prop}"]`)[0],
    button: (name: string) => all(`[data-studio="${name}"]`)[0]!,
    picker: (prop: string) => {
      const [row] = all(`[data-prop="${prop}"]`);
      return pickers.find(({ element }) => row !== undefined && element.parentElement === row);
    },
  };
}

type AnyClip = VideoClip | AudioClip;
const clipsIn = (timeline: EditTimeline) =>
  new Map<string, AnyClip>([...clipPlaces(timeline)].map(([id, { clip }]) => [id, clip]));
/** The ids of the clips that are others in `after` than in `before`. */
const changedIn = (before: EditTimeline, after: EditTimeline): string[] => {
  const was = clipsIn(before);
  return [...clipsIn(after)]
    .filter(([id, clip]) => JSON.stringify(clip) !== JSON.stringify(was.get(id)))
    .map(([id]) => id)
    .sort();
};

describe('Player', () => {
  it('offers both players on a clip that reads a play, and changes that clip alone', () => {
    const state = studio();
    const { picker } = panel(state, ['accuracy-1-clip']);
    const player = picker('play')!;
    expect(player.value).toBe('1');
    expect(player.options).toEqual([
      { value: '1', label: 'Ostrelle · HD' },
      { value: '2', label: 'Marlowick · HR' },
    ]);
    const before = state.timeline;
    player.onChange('2');
    expect(changedIn(before, state.timeline)).toEqual(['accuracy-1-clip']);
    expect(panel(state, ['accuracy-1-clip']).picker('play')!.value).toBe('2');
    state.undo();
    expect(state.timeline).toEqual(before);
  });

  it('is on none that reads no play, and in no project of one', () => {
    const state = studio();
    for (const id of ['background-gameplay', 'comparison-clip']) {
      expect(panel(state, [id]).row('play')).toBeUndefined();
    }
    const alone = newState(loadProject('k', builtinSceneLooks()));
    for (const [id, clip] of clipsIn(alone.timeline)) {
      if (clip.kind === 'scene') continue;
      expect(panel(alone, [id]).row('play'), id).toBeUndefined();
    }
    const all = [...clipsIn(alone.timeline).keys()];
    expect(panel(alone, all).row('play')).toBeUndefined();
    expect(panel(alone).text).not.toContain('Replays');
  });

  it('stands for the whole link of a clip that was clicked, and for the clip alone with Alt', () => {
    const state = studio();
    const link = [...linkOf(state.timeline, 'playfield-2')!.clips];
    expect(link).toContain('gameplay-audio-2');
    const before = state.timeline;
    panel(state, ['playfield-2'], link).picker('play')!.onChange('1');
    expect(changedIn(before, state.timeline)).toEqual(['gameplay-audio-2', 'playfield-2']);
    state.undo();
    panel(state, ['playfield-2']).picker('play')!.onChange('1');
    expect(changedIn(before, state.timeline)).toEqual(['playfield-2']);
    expect(panel(state, ['gameplay-audio-2'], link).picker('play')!.value).toBeNull();
  });

  it('says Mixed for several of different plays, and writes one to each in one step', () => {
    const state = studio();
    const ids = ['accuracy-1-clip', 'playfield-2', 'background-gameplay', 'comparison-clip'];
    const { picker, row } = panel(state, ids);
    expect(picker('play')!.value).toBeNull();
    expect(row('play')!.dataset.mixed).toBe('true');
    const before = state.timeline;
    picker('play')!.onChange('2');
    expect(changedIn(before, state.timeline)).toEqual(['accuracy-1-clip']);
    expect(panel(state, ids).picker('play')!.value).toBe('2');
    state.undo();
    expect(state.timeline).toEqual(before);
  });
});

describe('the sides of a comparison', () => {
  it.each([
    ['horizontal', 'Left'],
    ['vertical', 'Top'],
  ] as const)('are named by the players: %s', (shape, side) => {
    const state = studio({ shape });
    const { picker, row, text } = panel(state, ['comparison-clip']);
    expect(row('option:left-play')!.textContent).toContain(side);
    expect(text).not.toContain('Left or top play');
    expect(picker('option:left-play')!.options.map(({ label }) => label)).toEqual([
      'Ostrelle · HD',
      'Marlowick · HR',
    ]);
    picker('option:left-play')!.onChange('second');
    expect(clipsIn(state.timeline).get('comparison-clip')).toMatchObject({
      options: { 'left-play': 'second' },
    });
  });
});

describe('Reset options', () => {
  const reset = (state: StudioState, clip: string) =>
    panel(state, [clip]).button('reset-style-options') as FakeElement | undefined;

  it.each([
    ['arc', 'horizontal', false],
    ['riso', 'vertical', false],
    ['hairline', 'horizontal', true],
  ] as const)('is there where it has something to put back: %s, %s', (look, shape, there) => {
    const state = studio({ look, shape });
    expect(reset(state, 'comparison-clip') !== undefined).toBe(there);
    expect(reset(state, 'accuracy-2-clip') !== undefined).toBe(there);
    expect(reset(state, 'player-info-2-clip')).toBeDefined();
  });

  it('is there in a video of one play, where a side is an option like the others', () => {
    expect(hasOptionsToReset(studio().timeline, [LEFT_PLAY])).toBe(false);
    expect(hasOptionsToReset({}, [LEFT_PLAY])).toBe(true);
  });

  it('keeps what is compared only where the plays have sides', () => {
    const compare = { ...LEFT_PLAY, key: 'compare' };
    expect(hasOptionsToReset(studio().timeline, [LEFT_PLAY, compare])).toBe(false);
    expect(hasOptionsToReset(studio().timeline, [compare])).toBe(true);
  });

  it('asks for another opponent by the name of the one there is, and changes nothing itself', () => {
    const state = studio();
    const before = state.committed;
    const { button } = panel(state);
    asked = 0;
    expect(button('change-opponent').textContent).toBe('Change Marlowick…');
    button('change-opponent').click();
    expect(asked).toBe(1);
    expect(state.committed).toBe(before);
  });

  it('leaves the side and puts back the rest', () => {
    const state = studio({ look: 'hairline', left: 2 });
    const before = state.timeline;
    const clip = 'comparison-clip';
    state.edit({ op: 'setLook', clips: [clip], option: { key: 'ink', value: 'accent' } });
    reset(state, clip)!.click();
    expect(state.timeline).toEqual(before);
    expect(clipsIn(before).get(clip)).toMatchObject({ options: { 'left-play': 'second' } });
  });
});

describe('Replays', () => {
  it.each([
    ['horizontal', 'Left', 'Right'],
    ['vertical', 'Top', 'Bottom'],
  ] as const)('names who stands where: %s', (shape, first, second) => {
    const state = studio({ shape });
    const { text, button } = panel(state);
    expect(text).toContain(`Replays\n${first}Ostrelle · HD\n`);
    expect(text).toContain(`${second}Marlowick · HR\n`);
    button('swap-sides').click();
    const after = panel(state);
    expect(after.text).toContain(`${first}Marlowick · HR\n`);
    expect(after.text).toContain(`${second}Ostrelle · HD\n`);
    expect(changedIn(state.timeline, newVideo(FAILED, PASSED, { shape, left: 2 }))).toEqual([]);
  });

  it('says a name in full where the row cuts it short', () => {
    const [value] = panel(studio()).all('.studio-row__value');
    Object.assign(value!, { scrollWidth: 200, clientWidth: 90 });
    value!.dispatch('pointerover');
    expect(value!.dataset.tip).toBe('Ostrelle · HD');
  });

  it('writes a skin to every clip of one player, says what they have, and keeps nothing itself', () => {
    const state = studio();
    const ofFirst = [...clipsIn(state.timeline)]
      .filter(([, clip]) => ['playfield', 'fail', 'gameplayAudio'].includes(clip.kind))
      .filter(([, clip]) => playOf(clip) === 1)
      .map(([id]) => id)
      .sort();
    expect(ofFirst).toEqual(['fail', 'fail-audio', 'gameplay-audio-1', 'playfield-1']);
    const { timeline: before, ...rest } = state.committed;
    const { picker } = panel(state);
    expect(picker('replays:skin-1')!.value).toBe('builtin:clean');
    picker('replays:skin-1')!.onChange(NEON);
    expect(changedIn(before, state.timeline)).toEqual(ofFirst);
    const { timeline: _, ...restNow } = state.committed;
    expect(restNow).toEqual(rest);
    const after = panel(state);
    expect(after.picker('replays:skin-1')!.value).toBe(NEON);
    expect(after.picker('replays:skin-2')!.value).toBe('builtin:clean');
    state.undo();
    expect(state.timeline).toEqual(before);
  });

  it('says Mixed when the clips of one player differ', () => {
    const state = studio();
    state.edit({ op: 'setClipSkin', clips: ['gameplay-audio-2'], skinId: NEON });
    const { picker, row } = panel(state);
    expect(picker('replays:skin-2')!.value).toBeNull();
    expect(row('replays:skin-2')!.dataset.mixed).toBe('true');
    expect(picker('replays:skin-1')!.value).not.toBeNull();
  });

  it('leaves a locked clip as it is, as the menu of the header does', () => {
    const state = studio();
    state.edit({ op: 'setTrack', track: 'gameplay-audio-of-2', patch: { locked: true } });
    const before = state.timeline;
    panel(state).picker('replays:skin-2')!.onChange(NEON);
    expect(changedIn(before, state.timeline)).toEqual(['playfield-2']);
  });

  it('goes back and forth with undo and redo after a swap', () => {
    const state = studio();
    const before = state.timeline;
    panel(state).button('swap-sides').click();
    const swapped = state.timeline;
    expect(swapped).not.toEqual(before);
    state.undo();
    expect(state.timeline).toEqual(before);
    state.redo();
    expect(state.timeline).toEqual(swapped);
    panel(state).button('swap-sides').click();
    expect(state.timeline).toEqual(before);
  });
});
