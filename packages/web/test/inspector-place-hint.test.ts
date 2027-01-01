/**
 * The inspector is drawn again when the place a selected clip's own board gives the play changes
 * (the Place row hints it), and when the play's data stops being on its way (the Player tips).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SAMPLE_SCENE_DATA, builtinSceneLooks } from '@ord/core';
import type { BoardQuery, SceneData } from '@ord/core';
import { onePlay, cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { Inspector as InspectorType } from '../src/studio/panel/inspector.ts';
import type { ScenesLoad } from '../src/studio/preview/scene-asks.ts';
import { installFakeDom } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

const drawn = vi.hoisted(() => ({ times: 0, during: () => {} }));
vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: () => {
    drawn.times++;
    drawn.during();
    return [document.createElement('div')];
  },
}));

const { Inspector } = await import('../src/studio/panel/inspector.ts');

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLTextAreaElement', class {});
  drawn.times = 0;
  drawn.during = () => {};
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const placed = (rank: number): SceneData => ({
  ...SAMPLE_SCENE_DATA,
  online: { ...SAMPLE_SCENE_DATA.online!, leaderboardRank: rank },
});

function inspector(
  state: ReturnType<typeof newState>,
  sceneDataFor: (query: Readonly<BoardQuery>) => SceneData,
  scenesLoad: () => ScenesLoad = () => null,
  data: SceneData | null = placed(7),
  playEndPlace: () => number | null = () => null,
) {
  const noRows: readonly unknown[] = [];
  const config = {
    state,
    seed: () => ({}),
    facts: () => onePlay(FACTS),
    frameMs: () => 10,
    files: {},
    styleFolds: {},
    replayMods: () => [],
    drawnMods: () => [],
    playNames: () => [],
    boardRows: () => null,
    boardOrder: () => null,
    playEndPlace,
    newRow: () => null,
    boardsVersion: () => 0,
    rowSelection: { subscribe: () => () => undefined, rowsFor: () => noRows },
    rowPictures: () => ({}),
    boxes: () => new Map(),
    secondSceneData: () => null,
    sceneData: () => data,
    scenesLoad,
    undrawnOf: () => undefined,
    sceneDataFor,
    playhead: () => 0,
    seek: () => undefined,
    play: () => undefined,
    keys: () => ({ selection: null }),
    reveal: () => undefined,
    refreshFiles: () => undefined,
    openMixer: () => undefined,
    website: { version: 0, hint: () => null, videoSections: () => [] },
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  };
  return new Inspector(config as never) as InspectorType;
}

it('is drawn again when the place of the selected card’s own board changes', () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'results')!;
  state.selectClip(card.id);
  const own = { place: 7 };
  const made = inspector(state, () => placed(own.place));
  made.update();
  const first = drawn.times;
  made.update();
  expect(drawn.times).toBe(first);
  own.place = 3;
  made.update();
  expect(drawn.times).toBe(first + 1);
});

it('is drawn again when the live place of a selected text that shows it changes', async () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  await state.edit({ op: 'addElement', type: 'text', at: 0 });
  const text = elementClipsOf(state.timeline).find((clip) => clip.type === 'text')!;
  await state.edit({
    op: 'setLook',
    clips: [text.id],
    option: { key: 'text', value: '{rank}' },
  });
  state.selectClip(text.id);
  const live = { place: 7 };
  const made = inspector(
    state,
    () => placed(1),
    () => null,
    placed(1),
    () => live.place,
  );
  made.update();
  const first = drawn.times;
  live.place = 3;
  made.update();
  expect(drawn.times).toBe(first + 1);
});

it('asks for the board the card names after its Data changed', async () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'results')!;
  state.selectClip(card.id);
  const asked: (string | undefined)[] = [];
  const made = inspector(state, (query) => {
    asked.push(query.order);
    return placed(7);
  });
  made.update();
  expect(new Set(asked)).toEqual(new Set(['pp']));
  asked.length = 0;
  await state.edit({
    op: 'setLook',
    clips: [card.id],
    option: { key: 'order', value: 'score' },
  });
  made.update();
  expect(new Set(asked)).toEqual(new Set(['score']));
});

it('asks for no board for a selected clip that shows no place', () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
  state.selectClip(card.id);
  const sceneDataFor = vi.fn(() => placed(7));
  const made = inspector(state, sceneDataFor);
  made.update();
  made.update();
  expect(sceneDataFor).not.toHaveBeenCalled();
});

it('is drawn again when the play’s data stops being on its way', () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
  state.selectClip(card.id);
  const load: { now: ScenesLoad } = { now: 'loading' };
  // The data is on its way or failed only while the preview has none.
  const made = inspector(
    state,
    () => placed(7),
    () => load.now,
    null,
  );
  made.update();
  const first = drawn.times;
  made.update();
  expect(drawn.times).toBe(first);
  load.now = 'failed';
  made.update();
  expect(drawn.times).toBe(first + 1);
});

it('is not drawn again for the ask a drawing of it made', () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
  state.selectClip(card.id);
  const load: { now: ScenesLoad } = { now: null };
  // The Player section asks for the data it has none of while it is drawn.
  drawn.during = () => (load.now = 'loading');
  const made = inspector(
    state,
    () => placed(7),
    () => load.now,
    null,
  );
  made.update();
  const first = drawn.times;
  made.update();
  expect(drawn.times).toBe(first);
});
