/**
 * Which row the inspector scrolls a list of scores to when the rows selected change: the real
 * inspector on a stand-in page, with a clip panel of one list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RowId } from '@ord/core';
import { onePlay, playfieldClipsOf } from '@ord/core/edit';
import type { InspectorConfig } from '../src/studio/panel/inspector.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { RowSelection } from '../src/studio/panel/row-selection.ts';
import { selectableLines } from '../src/studio/panel/score-list.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

const ORDER: readonly RowId[] = ['s:1', 's:2', 's:3', 's:4', 's:5'];

vi.mock('../src/studio/panel/clip-panel.ts', () => ({
  clipPanel: (ctx: PanelContext) => {
    const selected = ctx.rowSelection.rowsFor(ctx.state.selected.clips);
    const list = document.createElement('div');
    list.className = 'studio-rows';
    list.append(
      ...selectableLines(ctx, ORDER, selected, (id) => {
        const line = document.createElement('div');
        line.className = selected.includes(id) ? 'is-selected' : '';
        line.dataset.row = id;
        line.dataset.focusKey = id;
        return line;
      }),
    );
    return [list];
  },
}));

const { Inspector } = await import('../src/studio/panel/inspector.ts');

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLTextAreaElement', class {});
});
afterEach(() => vi.unstubAllGlobals());

function lists() {
  const state = newState(wholeProject(), FAILED);
  state.selectClip(playfieldClipsOf(state.timeline)[0]!.id);
  const rowSelection = new RowSelection();
  const inspector = new Inspector({
    state,
    seed: () => ({}),
    facts: () => onePlay(FAILED),
    frameMs: () => 10,
    replayMods: () => [],
    drawnMods: () => [],
    playNames: () => [],
    newRow: () => null,
    boardsVersion: () => 0,
    rowSelection,
    rowPictures: () => ({}),
    boxes: () => new Map(),
    secondSceneData: () => null,
    sceneData: () => null,
    scenesLoad: () => null,
    undrawnOf: () => undefined,
    playhead: () => 0,
    keys: () => ({ selection: null }),
    website: { version: 0, hint: () => null, videoSections: () => [] },
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  } as unknown as InspectorConfig);
  const root = inspector.element as unknown as FakeElement;
  FakeElement.body.append(root);
  inspector.update();
  const row = (id: RowId): FakeElement => allOf(root, `[data-row="${id}"]`)[0]!;
  const act = (id: RowId, type: 'click' | 'keydown', more: object = {}): RowId[] => {
    const target = row(id);
    for (const listener of target.listeners.get(type) ?? []) {
      listener({
        type,
        key: ' ',
        target,
        preventDefault: () => {},
        stopPropagation: () => {},
        ...more,
      } as never);
    }
    inspector.update();
    return ORDER.filter((one) => row(one).revealed > 0);
  };
  return { act, row, rowSelection, state, inspector };
}

describe('the list of scores when the rows selected change', () => {
  it('goes to the row added by keyboard, which keeps the focus', () => {
    const { act, row } = lists();
    act('s:1', 'click');
    row('s:4').focus();
    expect(act('s:4', 'keydown', { ctrlKey: true })).toEqual(['s:4']);
    expect(document.activeElement).toBe(row('s:4'));
  });

  it('goes to the row a range was extended to, upwards as well', () => {
    const { act, row } = lists();
    act('s:5', 'click');
    row('s:2').focus();
    expect(act('s:2', 'keydown', { shiftKey: true })).toEqual(['s:2']);
  });

  it('goes to the row clicked with Ctrl', () => {
    const { act } = lists();
    act('s:1', 'click');
    expect(act('s:4', 'click', { ctrlKey: true })).toEqual(['s:4']);
  });

  it('stays where it is when a row is taken off', () => {
    const { act } = lists();
    act('s:1', 'click');
    act('s:4', 'click', { ctrlKey: true });
    expect(act('s:4', 'click', { ctrlKey: true })).toEqual([]);
  });

  it('goes to a row selected elsewhere', () => {
    const { act, row, rowSelection, state, inspector } = lists();
    act('s:1', 'click');
    rowSelection.set(state.selected.clips, ['s:5']);
    inspector.update();
    expect(row('s:5').revealed).toBe(1);
  });

  it('goes to the one row that is left of several when that is the row pressed', () => {
    const { act } = lists();
    act('s:1', 'click');
    act('s:4', 'click', { ctrlKey: true });
    expect(act('s:1', 'click')).toEqual(['s:1']);
  });
});
