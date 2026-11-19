/**
 * The studio's layout edits: snapping to the frame, the safe areas and other elements, styles and
 * options, scenes, order, reset and adding built-in elements back; and the studio's state:
 * a drag shown live and kept as one step, Esc taking it back, undo and redo.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  templateDesign,
} from '@ord/core';
import {
  addBuiltin,
  addElementOfType,
  addableBuiltins,
  addableRows,
  addableTypes,
  elementOf,
  renameElement,
  resetElement,
  resizedInPlace,
  setOption,
  setStyle,
  toggleScene,
  updateElement,
} from '../src/project/layout-edit.ts';
import { SAFE_AREAS, safeRect, snapLines, snapMove } from '../src/geometry/snapping.ts';
import type { StudioProject } from '../src/project/project.ts';
import { layoutPresetLook, settingsScenes } from '../src/project/project.ts';
import {
  loadProject,
  newState,
  newTimeline,
  projectMemory,
  saveProject,
} from './project-fixtures.ts';

describe('snapping', () => {
  it('pulls an edge or the centre onto the frame, a safe area or another element', () => {
    const lines = snapLines([{ x: 1000, y: 500, width: 100, height: 50 }]);
    // The left edge 5 px from the frame's left edge.
    expect(snapMove({ x: 5, y: 300, width: 50, height: 50 }, lines).rect.x).toBe(0);
    // The centre 4 px off the frame's centre.
    const centred = snapMove({ x: 964 - 50, y: 300, width: 100, height: 40 }, lines);
    expect(centred.rect.x).toBe(910);
    expect(centred.guides).toContainEqual({ axis: 'x', at: 960 });
    // Title safe: 5 % of the frame in from each edge.
    const safe = safeRect(SAFE_AREAS[0]!.fraction);
    expect(safe).toEqual({ x: 96, y: 54, width: 1728, height: 972 });
    expect(snapMove({ x: 100, y: 58, width: 50, height: 50 }, lines).rect).toMatchObject({
      x: 96,
      y: 54,
    });
    // The other element's bottom edge.
    expect(snapMove({ x: 1300, y: 553, width: 40, height: 40 }, lines).rect.y).toBe(550);
    // Too far from every line: unchanged, no guides.
    const free = snapMove({ x: 300, y: 300, width: 33, height: 33 }, snapLines([]));
    expect(free.rect).toEqual({ x: 300, y: 300, width: 33, height: 33 });
    expect(free.guides).toEqual([]);
  });
});

describe('layout edits', () => {
  const layout = defaultLayout();

  it('changes one element and leaves the layout given as it was', () => {
    const moved = updateElement(layout, 'pp', { rect: { x: 1, y: 2, width: 3, height: 4 } });
    expect(elementOf(moved, 'pp').rect).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(elementOf(layout, 'pp').rect).toEqual({ x: 1710, y: 134, width: 190, height: 40 });
    expect(() => updateElement(layout, 'nothing', {})).toThrow();
  });

  it('changes the style with its default options, keeping the box only when placed alike', () => {
    const withBox = updateElement(layout, 'score', {
      rect: { x: 5, y: 5, width: 100, height: 30 },
    });
    const skin = setStyle(withBox, 'score', 'builtin:score.skin', 'own');
    expect(elementOf(skin, 'score')).toMatchObject({ styleId: 'builtin:score.skin', rect: null });
    const kept = setStyle(withBox, 'score', 'builtin:score.classic', 'keep');
    expect(elementOf(kept, 'score').rect).toEqual({ x: 5, y: 5, width: 100, height: 30 });
    // Another size: the top left corner stays (the box is in the frame's first third).
    const small = setStyle(withBox, 'score', 'builtin:score.small', { width: 220, height: 34 });
    expect(elementOf(small, 'score').rect).toEqual({ x: 5, y: 5, width: 220, height: 34 });
    // The default score box (340 x 70 at the top right) keeps its right edge.
    const right = setStyle(layout, 'score', 'builtin:score.small', { width: 220, height: 34 });
    expect(elementOf(right, 'score').rect).toEqual({ x: 1680, y: 14, width: 220, height: 34 });
    // At its style's own place, it goes to the new style's.
    const own = updateElement(layout, 'score', { rect: null });
    const moved = setStyle(own, 'score', 'builtin:score.small', { width: 220, height: 34 });
    expect(elementOf(moved, 'score').rect).toBeNull();
    expect(() => setStyle(layout, 'score', 'builtin:pp.classic', 'keep')).toThrow();
    const option = setOption(layout, 'leaderboard', 'rows', 8);
    expect(elementOf(option, 'leaderboard').options).toMatchObject({ rows: 8, order: 'score' });
  });

  it('keeps a leaderboard’s order and mods filter when its style is set, and no other option', () => {
    let board = setOption(layout, 'leaderboard', 'rows', 9);
    board = setOption(board, 'leaderboard', 'order', 'pp');
    board = setOption(board, 'leaderboard', 'modsMode', 'custom');
    board = setOption(board, 'leaderboard', 'modsCombos', 'NM,DT');
    board = setOption(board, 'leaderboard', 'modsSd', false);
    const next = setStyle(board, 'leaderboard', 'builtin:leaderboard.compact', 'keep');
    expect(elementOf(next, 'leaderboard').options).toMatchObject({
      rows: 7,
      order: 'pp',
      modsMode: 'custom',
      modsCombos: 'NM,DT',
      modsHd: true,
      modsSd: false,
      modsPf: true,
    });
    // Choosing the style it has again (also what "Reset options" and importing the same pack
    // again do) starts the look's options over; the order and the filter are data and stay.
    const again = setOption(next, 'leaderboard', 'rows', 9);
    const reset = setStyle(again, 'leaderboard', 'builtin:leaderboard.compact', 'keep');
    expect(elementOf(reset, 'leaderboard').options).toMatchObject({
      rows: 7,
      order: 'pp',
      modsMode: 'custom',
      modsCombos: 'NM,DT',
      modsSd: false,
    });
  });

  it('resizes a box where it is: by its near edge in an outer third, else by its middle', () => {
    const size = { width: 100, height: 20 };
    expect(resizedInPlace({ x: 10, y: 10, width: 50, height: 10 }, size)).toEqual({
      x: 10,
      y: 10,
      ...size,
    });
    expect(resizedInPlace({ x: 1800, y: 1000, width: 100, height: 60 }, size)).toEqual({
      x: 1800,
      y: 1040,
      ...size,
    });
    expect(resizedInPlace({ x: 900, y: 500, width: 120, height: 80 }, size)).toEqual({
      x: 910,
      y: 530,
      ...size,
    });
  });

  it('toggles scenes within the type’s, keeping at least one', () => {
    const both = toggleScene(layout, 'pp', 'results');
    expect(elementOf(both, 'pp').scenes).toEqual(['gameplay', 'results']);
    expect(elementOf(toggleScene(both, 'pp', 'gameplay'), 'pp').scenes).toEqual(['results']);
    // The only scene stays; a scene the type cannot show in is not added.
    expect(elementOf(toggleScene(layout, 'pp', 'gameplay'), 'pp').scenes).toEqual(['gameplay']);
    expect(elementOf(toggleScene(layout, 'score', 'results'), 'score').scenes).toEqual([
      'gameplay',
    ]);
  });

  it('renames an element and resets it', () => {
    expect(elementOf(renameElement(layout, 'pp', '  Live pp '), 'pp').name).toBe('Live pp');
    expect(elementOf(renameElement(layout, 'pp', ' '), 'pp').name).toBeNull();
    const changed = updateElement(setOption(layout, 'pp', 'showFc', false), 'pp', {
      rect: { x: 0, y: 0, width: 10, height: 10 },
      rotation: 30,
      opacity: 0.5,
      visible: false,
    });
    expect(elementOf(resetElement(changed, 'pp'), 'pp')).toEqual(elementOf(layout, 'pp'));
  });

  it('adds back built-in elements that are hidden or missing', () => {
    expect(addableBuiltins(layout)).toContain('stars');
    expect(addableBuiltins(layout)).not.toContain('pp');
    expect(elementOf(addBuiltin(layout, 'stars'), 'stars').visible).toBe(true);
    const bare = layoutPresetLook(BUILTIN_LAYOUT_PRESETS[2]!.id)!.layout;
    expect(bare.elements.some((element) => element.id === 'leaderboard')).toBe(false);
    const added = addBuiltin(bare, 'leaderboard');
    expect(added.elements.at(-1)).toMatchObject({ id: 'leaderboard', visible: true });
  });

  it('offers the types without a built-in element (the map info bar) until they show', () => {
    const layout = defaultLayout();
    expect(addableTypes(layout)).toEqual(['mapInfo']);
    const { layout: added, id } = addElementOfType(layout, 'mapInfo');
    expect(id).toBe('mapInfo');
    expect(added.elements.at(-1)).toMatchObject({
      type: 'mapInfo',
      styleId: 'builtin:mapInfo.broadcast',
      options: { corners: true, player: true },
      rect: null,
      visible: true,
      scenes: ['gameplay'],
    });
    expect(addableTypes(added)).toEqual([]);
    // Hidden, it is offered again, and shown where it was.
    const hidden = updateElement(added, 'mapInfo', {
      visible: false,
      rect: { x: 1, y: 2, width: 3, height: 4 },
    });
    expect(addableTypes(hidden)).toEqual(['mapInfo']);
    const shown = addElementOfType(hidden, 'mapInfo');
    expect(shown.layout.elements).toHaveLength(added.elements.length);
    expect(elementOf(shown.layout, 'mapInfo')).toMatchObject({ visible: true, rect: { x: 1 } });
    // One only in the results is shown in the gameplay too.
    const elsewhere = updateElement(added, 'mapInfo', { scenes: ['results'] });
    expect(addableTypes(elsewhere)).toEqual(['mapInfo']);
    expect(elementOf(addElementOfType(elsewhere, 'mapInfo').layout, 'mapInfo').scenes).toEqual([
      'gameplay',
      'results',
    ]);
    // Another element already named so: the new one takes a number.
    const named = { elements: [{ ...elementOf(defaultLayout(), 'pp'), id: 'mapInfo' }] };
    expect(addElementOfType(named, 'mapInfo').id).toBe('mapInfo-2');
  });
});

describe('the elements offered to put in the video', () => {
  it('lists one row for each type, with the style the element will have', () => {
    const rows = addableRows(defaultLayout());
    const types = rows.map((row) => row.type);
    expect(new Set(types).size).toBe(types.length);
    expect(rows.find((row) => row.type === 'mapInfo')).toMatchObject({
      kind: 'type',
      styleId: 'builtin:mapInfo.broadcast',
    });
    // Hidden, the classic score puts that element back, not a skin one.
    const hidden = updateElement(defaultLayout(), 'skinScore', { visible: false });
    expect(addableRows(hidden).find((row) => row.type === 'score')).toMatchObject({
      kind: 'builtin',
      id: 'score',
      styleId: 'builtin:score.classic',
    });
  });

  it('lists no type the video already shows, whatever the other default element is', () => {
    // The classic key overlay is shown and the skin's is hidden: no row.
    expect(addableRows(defaultLayout()).some((row) => row.type === 'keys')).toBe(false);
    expect(addableRows(defaultLayout()).some((row) => row.type === 'score')).toBe(false);
  });

  it('puts back the skin element under the same name when it is the one that is missing', () => {
    const layout = updateElement(
      updateElement(defaultLayout(), 'skinScore', { visible: false }),
      'score',
      { visible: false },
    );
    // Both are missing: the one in the type's default style first.
    expect(addableRows(layout).find((row) => row.type === 'score')).toMatchObject({ id: 'score' });
    const nothing = updateElement(layout, 'score', { visible: true });
    expect(addableRows(nothing).some((row) => row.type === 'score')).toBe(false);
  });
});

/** The scenes of the default export settings. */
const SCENES = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });

function project(): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: SCENES,
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: 'builtin:stable-plus',
    edited: false,
    thumbnail: templateDesign(),
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

describe('the studio’s state', () => {
  it('shows a drag live, keeps it as one step, and undoes and redoes it', () => {
    const state = newState(project());
    const changes: string[] = [];
    state.subscribe((change) => changes.push(change));
    for (const x of [10, 20, 30]) {
      state.preview({ layout: updateElement(state.committed.layout, 'pp', { rotation: x }) });
    }
    expect(state.dragging).toBe(true);
    expect(elementOf(state.layout, 'pp').rotation).toBe(30);
    expect(state.undoLabel).toBeNull();
    state.finish('Turn pp');
    expect(state.dragging).toBe(false);
    expect(state.project.edited).toBe(true);
    expect(state.undoLabel).toBe('Turn pp');
    expect(state.undo()).toBe('Turn pp');
    expect(elementOf(state.layout, 'pp').rotation).toBe(0);
    expect(state.project.edited).toBe(false);
    expect(state.redo()).toBe('Turn pp');
    expect(elementOf(state.layout, 'pp').rotation).toBe(30);
    expect(changes.every((change) => change === 'project')).toBe(true);
  });

  it('marks the default look edited after a change of the look, not of the time line', () => {
    const state = newState({ ...project(), layoutPresetId: null });
    state.commit({ timeline: { ...state.timeline, clockRate: 1.5 } }, 'Rate', false);
    expect(state.project.edited).toBe(false);
    state.commit({ layout: updateElement(state.layout, 'pp', { opacity: 0.5 }) }, 'Opacity');
    expect(state.project.edited).toBe(true);
  });

  it('takes a drag back with Esc, and keeps no step for a drag that changed nothing', () => {
    const state = newState(project());
    state.preview({ layout: updateElement(state.layout, 'pp', { opacity: 0.2 }) });
    expect(state.cancel()).toBe(true);
    expect(elementOf(state.layout, 'pp').opacity).toBe(1);
    expect(state.cancel()).toBe(false);
    // As the monitor previews a drag back to where it began: no step, and not edited.
    state.preview({ layout: updateElement(state.committed.layout, 'pp', { rotation: 5 }) });
    state.preview({ layout: updateElement(state.committed.layout, 'pp', {}) });
    state.finish('Move pp');
    expect(state.undoLabel).toBeNull();
    expect(state.project.edited).toBe(false);
  });

  it('knows whether an element or a clip was selected last', () => {
    const state = newState(project());
    expect(state.lastSelected).toBeNull();
    state.selectElement('pp');
    state.selectClip('results');
    expect(state.lastSelected).toBe('clip');
    state.selectElement('pp');
    expect(state.lastSelected).toBe('element');
    state.selectElement(null);
    expect(state.lastSelected).toBe('clip');
  });

  it('starts again from a project without the history', () => {
    const state = newState(project());
    state.commit({ layout: updateElement(state.layout, 'pp', { opacity: 0.5 }) }, 'Opacity');
    state.reset({ ...project(), layoutPresetId: null });
    expect(state.undoLabel).toBeNull();
    expect(elementOf(state.layout, 'pp').opacity).toBe(1);
  });

  it('forgets a selection an undo takes away', () => {
    const state = newState(project());
    state.commit({ layout: addBuiltin(state.layout, 'stars') }, 'Add');
    state.selectElement('stars');
    const noHud = layoutPresetLook('builtin:no-hud')!;
    state.commit({ ...noHud, layoutPresetId: 'builtin:no-hud', edited: false }, 'Apply No HUD');
    expect(state.element).toBeNull();
    expect(state.project.edited).toBe(false);
  });
});

describe('projects and presets kept', () => {
  it('keeps a project per replay, and does not start a new one from its look', () => {
    const store = projectMemory();
    const fresh = loadProject('replay:1', SCENES, store);
    expect(fresh.layout).toEqual(defaultLayout());
    const edited = { ...fresh, layout: updateElement(fresh.layout, 'pp', { rotation: 12 }) };
    saveProject('replay:1', edited, store);
    expect(elementOf(loadProject('replay:1', SCENES, store).layout, 'pp').rotation).toBe(12);
    const next = loadProject('replay:2', SCENES, store);
    expect(next.layout).toEqual(defaultLayout());
  });

  it('drops a stored project that no longer passes', () => {
    const store = projectMemory();
    store.set('replay:1', { layout: 5 });
    expect(loadProject('replay:1', SCENES, store).layout).toEqual(defaultLayout());
    store.set('replay:1', 'nope');
    expect(loadProject('replay:1', SCENES, store).layout).toEqual(defaultLayout());
  });
});
