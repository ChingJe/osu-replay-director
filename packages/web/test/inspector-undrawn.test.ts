/**
 * The Inspector's line about a clip the preview could not draw: the panel is drawn again when a
 * record comes or goes, and only the clip that has one gets the line.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FrameLimitError, builtinSceneLooks } from '@ord/core';
import { onePlay, elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import {
  currentStyles,
  setInstalledPacks,
  setInstalledPacksUnread,
} from '../src/render/pack/installed-packs.ts';
import { UndrawnLog, packFailure } from '../src/render/pack/undrawn.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { installFakeDom } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

const drawn = vi.hoisted(() => ({ lines: [] as (string | null)[] }));

vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: (ctx: PanelContext) => {
    const id = ctx.state.selected.clips[0];
    const clip = elementClipsOf(ctx.state.timeline).find((each) => each.id === id)!;
    drawn.lines.push(ctx.undrawnLine([clip]));
    return [document.createElement('div')];
  },
}));

const { Inspector } = await import('../src/studio/panel/inspector.ts');
const { stylePicker, styleDetails } = await import('../src/studio/panel/style-section.ts');

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLTextAreaElement', class {});
  drawn.lines = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function inspector(state: ReturnType<typeof newState>, log: UndrawnLog) {
  const noRows: readonly unknown[] = [];
  return new Inspector({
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
    playEndPlace: () => null,
    newRow: () => null,
    boardsVersion: () => 0,
    rowSelection: { subscribe: () => () => undefined, rowsFor: () => noRows },
    rowPictures: () => ({}),
    boxes: () => new Map(),
    secondSceneData: () => null,
    sceneData: () => null,
    scenesLoad: () => null,
    undrawnOf: (clip: Parameters<UndrawnLog['of']>[0]) => log.of(clip),
    sceneDataFor: () => null,
    playhead: () => 0,
    seek: () => undefined,
    play: () => undefined,
    keys: () => ({ selection: null }),
    reveal: () => undefined,
    refreshFiles: () => undefined,
    openMixer: () => undefined,
    website: { version: 0, hint: () => null, videoSections: () => [] },
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  } as never);
}

it('gives the line to the clip that was not drawn, and takes it away with its record', async () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  await state.edit({ op: 'addElement', type: 'pp', at: 0 });
  await state.edit({ op: 'addElement', type: 'pp', at: 0 });
  const [heavy, light] = elementClipsOf(state.timeline)
    .filter((clip) => clip.type === 'pp')
    .slice(-2) as [ElementClip, ElementClip];
  expect(light.styleId).toBe(heavy.styleId);
  const log = new UndrawnLog();
  state.selectClip(heavy.id);
  const made = inspector(state, log);
  made.update();
  made.update();
  expect(drawn.lines).toEqual([null]);

  log.note(heavy.id, 12_000, packFailure(heavy.styleId, new FrameLimitError('over')));
  made.update();
  made.update();
  const line = 'Not drawn at 0:12: this style draws too much in one frame.';
  expect(drawn.lines).toEqual([null, line]);

  state.selectClip(light.id);
  made.update();
  expect(drawn.lines).toEqual([null, line, null]);

  state.selectClip(heavy.id);
  made.update();
  // As the preview does once it has drawn a frame of a changed project without the failure.
  log.madeOf({});
  made.update();
  log.settle();
  made.update();
  expect(drawn.lines.slice(3)).toEqual([line, null]);
});

it('is a problem of the Style section, also for clips in different styles', () => {
  const rows = styleDetails({
    styleId: null,
    styles: [],
    undrawn: 'Not drawn at 0:12: this style draws too much in one frame.',
  } as never);
  expect(rows.map((row) => [row.className, row.textContent])).toEqual([
    ['studio-problem', 'Not drawn at 0:12: this style draws too much in one frame.'],
  ]);
  expect(styleDetails({ styleId: null, styles: [], undrawn: null } as never)).toEqual([]);
});

it('says in the picker that the installed packs could not be read', () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const [style] = currentStyles().stylesOf('combo');
  const picker = () =>
    stylePicker({
      state,
      type: 'combo',
      styleId: style!.id,
      styles: [style!],
      folds: { isOpen: () => true, setOpen: () => undefined },
    } as never).textContent;
  expect(picker()).not.toContain('could not be read');
  setInstalledPacksUnread();
  expect(picker()).toContain('The installed style packs could not be read.');
  setInstalledPacks([]);
  expect(picker()).not.toContain('could not be read');
});
