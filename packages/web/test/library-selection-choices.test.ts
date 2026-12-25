/** Which selections count as the user's own (an import leaves those alone). */
import { beforeEach, expect, it } from 'vitest';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { buildIndex } from '../src/library/library-index.ts';
import { queryBeatmaps } from '../src/library/query.ts';
import { DEFAULT_LIBRARY_PREFS } from '../src/prefs/library-prefs.ts';
import { LibrarySelection } from '../src/shell/screen/library-selection.ts';
import { initialState } from '../src/shell/screen/library-state.ts';
import { beatmapSet, md5 } from './library-fixtures.ts';

const index = buildIndex(
  [
    beatmapSet({ id: 'stable:a', title: 'Alpha' }, [{ md5: md5('a') }]),
    beatmapSet({ id: 'stable:b', title: 'Beta' }, [{ md5: md5('b') }]),
  ],
  [],
);
const ALPHA = { setId: 'stable:a', md5: md5('a') };

let selection: LibrarySelection;
const lib = {
  state: initialState(DEFAULT_LIBRARY_PREFS),
  data: { beatmaps: queryBeatmaps(index, EMPTY_FILTER, DEFAULT_LIBRARY_PREFS.beatmapSort, 0) },
  tabs: {
    setList: { setSelection: () => {}, revealSelection: () => {} },
    topBar: {},
  },
  detail: { renderDetail: () => {} },
  scheduleSave: () => {},
};

beforeEach(() => {
  lib.state = { ...initialState(DEFAULT_LIBRARY_PREFS), tab: 'beatmaps', selection: ALPHA };
  selection = new LibrarySelection(lib as never);
});

it('counts a click on a set, also on the one selected', () => {
  selection.chooseSet('stable:b');
  expect(lib.state.selection?.setId).toBe('stable:b');
  selection.chooseSet('stable:b');
  expect(selection.choices).toBe(2);
});

it('counts a click on a difficulty', () => {
  selection.choose(ALPHA);
  expect(selection.choices).toBe(1);
});

it('counts the keys that move the selection', () => {
  for (const action of ['next', 'previous', 'nextSet', 'previousSet'] as const) {
    selection.runAction(action);
  }
  expect(selection.choices).toBe(4);
});

it('does not count what the program selects', () => {
  selection.selectSet('stable:b');
  selection.select(ALPHA, { reveal: false });
  expect(lib.state.selection).toEqual(ALPHA);
  expect(selection.choices).toBe(0);
});
