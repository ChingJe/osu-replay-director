/** The numbers of the selected difficulty after its file could not be read once, and Compare two… of its replays. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DifficultyLoader } from '../src/library/difficulty-loader.ts';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { buildIndex } from '../src/library/library-index.ts';
import { queryBeatmaps } from '../src/library/query.ts';
import { DEFAULT_LIBRARY_PREFS } from '../src/prefs/library-prefs.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { DetailPanel } from '../src/shell/detail/detail-panel.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { beatmapSet, replay } from './library-fixtures.ts';

let readable: boolean;
let reads: number;
let panel: DetailPanel;
let element: FakeElement;
let compared: string[];

/** Shows the difficulty as the screen does each time the library is listed. */
function list(replays = 0): void {
  const plays = Array.from({ length: replays }, (_, at) =>
    replay({ id: `imported:r${at}`, score: 1_000_000 - at }),
  );
  const index = buildIndex([beatmapSet()], plays);
  const { sets } = queryBeatmaps(index, EMPTY_FILTER, DEFAULT_LIBRARY_PREFS.beatmapSort, 0);
  panel.show(sets[0]!, sets[0]!.matches[0]!, false);
}

const circles = (): string =>
  element.querySelector('[data-stat="Circles"] .stat__value')!.textContent;

beforeEach(() => {
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {}, removeProperty: () => {} });
    return made;
  }) as never;
  const manifest = { id: 'imported:1', files: { 'map.osu': 'map.osu' } };
  vi.stubGlobal('window', {
    addEventListener: () => {},
    ord: { invoke: async () => ({ ok: true, value: manifest }) },
  });
  readable = false;
  reads = 0;
  compared = [];
  vi.stubGlobal('fetch', async () => {
    reads++;
    return new Response(sampleOsuFile(), { status: readable ? 200 : 500 });
  });
  panel = new DetailPanel({
    loader: new DifficultyLoader(),
    leaderboard: { hide: () => {}, show: () => {} } as never,
    auto: () => DEFAULT_PREFS.auto,
    reading: () => false,
    onSelect: () => {},
    onPlay: () => {},
    onAutoChange: () => {},
    setMenu: () => [],
    replayMenu: () => [],
    compare: (first) => compared.push(first.id),
  });
  element = panel.element as unknown as FakeElement;
});

afterEach(() => vi.unstubAllGlobals());

it('come when the library is listed again and the file can be read', async () => {
  list();
  await until(() => reads === 1, { what: 'the read of the difficulty' });
  await quietFor(50);
  expect(circles()).toBe('—');
  readable = true;
  list();
  await until(() => circles() !== '—', { what: 'the number of circles' });
  expect(circles()).toBe('2');
});

it('are not asked for again and again on the Auto tab', async () => {
  list();
  element.querySelector('[data-subtab="auto"]')!.click();
  await until(() => reads === 1, { what: 'the read of the difficulty' });
  await quietFor(100);
  expect(reads).toBe(1);
});

it('are read once while the library is listed several times during the read', async () => {
  readable = true;
  list();
  list();
  list();
  await until(() => circles() !== '—', { what: 'the number of circles' });
  expect(reads).toBe(1);
});

it('compares two of the local replays of a difficulty that has two, from the top row', () => {
  const compare = () => element.querySelector('[data-action="compare"]');
  list(1);
  expect(compare()).toBeNull();
  list(3);
  expect(compare()!.textContent).toBe('Compare two…');
  compare()!.click();
  const top = element.querySelector('[data-replay]')!.getAttribute('data-replay');
  expect(compared).toEqual([top]);
  expect(compared).toEqual(['imported:r0']);
  element.querySelector('[data-subtab="online"]')!.click();
  expect(compare()).toBeNull();
});
