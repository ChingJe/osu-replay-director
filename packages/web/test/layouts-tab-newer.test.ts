/** The layout presets a newer version wrote, in the Layouts tab: told of, with nothing to press. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtinSceneLooks, layoutPresetOfShape } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

let answers: Record<string, unknown>;

beforeEach(() => {
  installFakeDom();
  answers = {};
  const ord = {
    invoke: async (channel: string) =>
      answers[channel] ?? { ok: true, value: channel === 'app.info' ? { version: '1.0.0' } : [] },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (globalThis as unknown as { window?: unknown }).window;
});

async function panel(shape: FrameShape = 'horizontal'): Promise<FakeElement[]> {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const timeline = shape === 'vertical' ? { shape, ...project.timeline } : project.timeline;
  const library = new LayoutPresetLibrary();
  const tab = new LayoutsTab({
    state: newState({ ...project, timeline }),
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets: library,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast: () => {},
    skinPictures: () => Promise.reject(new Error('no skins in this test')),
    changed: () => {},
    statusChanged: () => {},
  });
  await library.refresh();
  return tab.render() as unknown as FakeElement[];
}

const found = (nodes: FakeElement[], selector: string): FakeElement[] =>
  nodes.flatMap((node) => allOf(node, selector));

/** What the group of the user's own layout presets says under its rows. */
const said = (nodes: FakeElement[], group = 'layouts-mine'): string[] =>
  found(nodes, `[data-bin-body="${group}"]`)
    .flatMap((body) => allOf(body, '.studio-empty'))
    .map((node) => node.textContent);

it('says for each one that the app has to be updated, by its name or its file', async () => {
  const value = [
    { id: 'a1', name: 'Channel look' },
    { id: 'b2', name: null },
    { id: 'c3', name: null, problem: 'This layout preset is too large to read.' },
  ];
  answers['layoutPresets.listNewer'] = { ok: true, value };
  const nodes = await panel();
  const rows = found(nodes, '[data-newer-preset]');
  const sentence =
    'This layout preset was made by a newer version of osu-replay-director. Update the app to open it.';
  expect(rows.map((row) => row.textContent)).toEqual([
    `Channel look${sentence}`,
    `b2.json${sentence}`,
    'c3.jsonThis layout preset is too large to read.',
  ]);
  expect(rows.flatMap((row) => allOf(row, 'button'))).toEqual([]);
  expect(found(nodes, '[data-bin="layouts-mine"]')[0]!.textContent).toContain('3');
  expect(said(nodes)).toEqual([]);
});

const TOO_LARGE = 'This layout preset is too large to open.';
const own = (id: string, shape: FrameShape) => ({
  id,
  modifiedAt: 0,
  layoutPreset: layoutPresetOfShape(sampleLayoutPreset(`Mine ${id}`), shape),
});

it.each([
  ['horizontal', 'layouts-mine', 'Mine 1'],
  ['vertical', 'layouts-vertical', 'Mine 2'],
] as const)(
  'puts them after the user’s own of the project’s shape: %s, in %s',
  async (shape, group, last) => {
    const value = [own('1', 'horizontal'), own('2', 'vertical')];
    answers['layoutPresets.list'] = { ok: true, value };
    const rowsOf = (nodes: FakeElement[], id: string): string[] =>
      found(nodes, `[data-bin-body="${id}"]`)[0]!.children.map((row) => row.textContent);
    const countOf = (nodes: FakeElement[], id: string): number =>
      Number(found(nodes, `[data-bin="${id}"]`)[0]!.textContent.replace(/\D/g, ''));
    const before = await panel(shape);
    answers['layoutPresets.listNewer'] = {
      ok: true,
      value: [
        { id: 'a1', name: 'Channel look' },
        { id: 'b2', name: null, problem: TOO_LARGE },
      ],
    };
    const nodes = await panel(shape);
    const rows = rowsOf(nodes, group);
    const first = rows.findIndex((row) => row.startsWith('Channel look'));
    expect(rows[first - 1]).toContain(last);
    expect(rows[first + 1]).toBe(`b2.json${TOO_LARGE}`);
    expect(rows[first + 2]).toContain('Save current as layout preset');
    expect(rows.toSpliced(first, 2)).toEqual(rowsOf(before, group));
    expect(countOf(nodes, group)).toBe(countOf(before, group) + 2);
    expect(found(nodes, '[data-newer-preset]')).toHaveLength(2);
  },
);

it('does not call a group empty that has only such ones, nor the vertical one, which has a built-in', async () => {
  expect(said(await panel())).toHaveLength(1);
  expect(said(await panel('vertical'), 'layouts-vertical')).toEqual([]);
  answers['layoutPresets.listNewer'] = { ok: true, value: [{ id: 'a1', name: 'Channel look' }] };
  expect(said(await panel())).toEqual([]);
  expect(said(await panel('vertical'), 'layouts-vertical')).toEqual([]);
});

it('lists the others all the same when they cannot be told', async () => {
  const error = { code: 'INTERNAL', message: 'EIO: i/o error, read' };
  answers['layoutPresets.listNewer'] = { ok: false, error };
  const nodes = await panel();
  expect(found(nodes, '[data-newer-preset]')).toEqual([]);
  expect(said(nodes)).toEqual([expect.stringContaining('Save the look as a layout preset')]);
});

it('does not show the words of the system when the layout presets cannot be read', async () => {
  const error = { code: 'INTERNAL', message: 'EACCES: permission denied, scandir' };
  answers['layoutPresets.list'] = { ok: false, error };
  expect(said(await panel())).toEqual([
    'Your layout presets cannot be read: Something went wrong in the application.',
  ]);
});
