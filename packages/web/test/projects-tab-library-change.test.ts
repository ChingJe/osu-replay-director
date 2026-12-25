/** The Projects tab, as the library screen draws it, follows what comes into the library. */
import { afterEach, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import { buildIndex } from '../src/library/library-index.ts';
import { queryBeatmaps, queryReplays } from '../src/library/query.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { LibraryScreen } from '../src/shell/screen/library-screen.ts';
import { initialState } from '../src/shell/screen/library-state.ts';
import { LibraryTabs } from '../src/shell/screen/library-tabs.ts';
import { FakeElement } from './fake-dom.ts';
import { openProjects } from './several-projects.ts';

vi.mock('../src/export-ui/queue-panel.ts', () => ({
  createQueuePanel: () => ({ button: el('button'), busy: () => false }),
}));
vi.mock('../src/shell/lists/set-list.ts', () => ({
  SetList: class {
    setSets(): void {}
    setSelection(): void {}
  },
}));
vi.mock('../src/shell/lists/replays-tab.ts', () => ({
  ReplaysTab: class {
    element = el('div');
    show(): void {}
  },
}));

afterEach(() => vi.unstubAllGlobals());

/** The tabs of a library screen that shows Projects, over a library with nothing in it yet. */
function openTabs() {
  const index = buildIndex([], []);
  const state = { ...initialState(DEFAULT_PREFS.library), tab: 'projects' as const };
  const data = {
    index,
    listed: true,
    beatmaps: queryBeatmaps(index, state.filter, state.beatmapSort, 0),
    replays: queryReplays(index, state.filter, state.replaySort, 0),
  };
  const lib = {
    state,
    data,
    prefs: DEFAULT_PREFS,
    statuses: null,
    reading: false,
    detail: {
      online: { lookup: {}, api: { usable: false } },
      panel: { element: el('div') },
      followPreview: () => {},
    },
  } as unknown as LibraryScreen;
  return { data, tabs: new LibraryTabs(lib) };
}

it('shows in the open tab that a beatmap has come into the library', async () => {
  const { settled } = await openProjects();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  const { data, tabs } = openTabs();
  const state = (): string | undefined =>
    (tabs.body as unknown as FakeElement).querySelector('[data-project="a1"]')?.dataset.state;
  tabs.render();
  await settled();
  expect(state()).toBe('missing');

  const replay = {
    id: `stable:${'a'.repeat(32)}`,
    info: {},
    difficulty: { info: { background: null } },
  };
  data.index = { ...data.index, replays: [replay as never] };
  tabs.render();
  expect(state()).toBe('ready');
});
