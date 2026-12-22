/** The layout presets a newer version wrote, in the Layouts tab: told of, with nothing to press. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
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

async function panel(): Promise<FakeElement[]> {
  const library = new LayoutPresetLibrary();
  const tab = new LayoutsTab({
    state: newState(loadProject('replay:1', builtinSceneLooks(), projectMemory())),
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
  expect(found(nodes, '.studio-empty')).toEqual([]);
});

it('lists the others all the same when they cannot be told', async () => {
  const error = { code: 'INTERNAL', message: 'EIO: i/o error, read' };
  answers['layoutPresets.listNewer'] = { ok: false, error };
  const nodes = await panel();
  expect(found(nodes, '[data-newer-preset]')).toEqual([]);
  expect(found(nodes, '.studio-empty').map((node) => node.textContent)).toEqual([
    expect.stringContaining('Save the look as a layout preset'),
  ]);
});

it('does not show the words of the system when the layout presets cannot be read', async () => {
  const error = { code: 'INTERNAL', message: 'EACCES: permission denied, scandir' };
  answers['layoutPresets.list'] = { ok: false, error };
  expect(found(await panel(), '.studio-empty').map((node) => node.textContent)).toEqual([
    'Your layout presets cannot be read: Something went wrong in the application.',
  ]);
});
