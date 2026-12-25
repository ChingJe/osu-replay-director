/** What the user clicks in the lists and the detail panel counts as their own selection. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { DetailPanelOptions } from '../src/shell/detail/detail-panel.ts';
import type { SetListOptions } from '../src/shell/lists/set-list.ts';
import { LibraryDetail } from '../src/shell/detail/library-detail-view.ts';
import type { LibraryScreen } from '../src/shell/screen/library-screen.ts';
import { initialState } from '../src/shell/screen/library-state.ts';
import { LibraryTabs } from '../src/shell/screen/library-tabs.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

vi.mock('../src/shell/lists/replays-tab.ts', () => ({
  ReplaysTab: class {
    element = el('div');
  },
}));

let list: SetListOptions;
let panel: DetailPanelOptions;

vi.mock('../src/export-ui/queue-panel.ts', () => ({
  createQueuePanel: () => ({ button: el('button'), busy: () => false }),
}));
vi.mock('../src/shell/lists/set-list.ts', () => ({
  SetList: class {
    constructor(options: SetListOptions) {
      list = options;
    }
  },
}));
vi.mock('../src/shell/detail/detail-panel.ts', () => ({
  DetailPanel: class {
    constructor(options: DetailPanelOptions) {
      panel = options;
    }
  },
}));

afterEach(() => vi.unstubAllGlobals());

const selection = { chooseSet: vi.fn(), choose: vi.fn(), play: vi.fn() };
const lib = {
  selection,
  prefs: DEFAULT_PREFS,
  state: initialState(DEFAULT_PREFS.library),
  detail: { online: { lookup: {}, api: { usable: false } }, panel: { element: null } },
  data: { index: { replays: [] } },
} as unknown as LibraryScreen;

beforeEach(() => {
  vi.clearAllMocks();
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
});

it('counts a set clicked or played in the list', () => {
  new LibraryTabs(lib);
  list.onSelect('stable:a');
  list.onPlay('stable:b');
  expect(selection.chooseSet.mock.calls).toEqual([['stable:a'], ['stable:b']]);
});

it('counts a difficulty clicked in the detail panel', () => {
  new LibraryDetail(lib);
  const clicked = { setId: 'stable:a', md5: 'a'.repeat(32) };
  panel.onSelect(clicked);
  expect(selection.choose.mock.calls).toEqual([[clicked]]);
});
