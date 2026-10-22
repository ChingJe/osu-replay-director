// The library model's shapes, fixed before it is implemented. Behaviour tests come with the
// implementation; these check the constants and the signatures that other code relies on.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { BeatmapSetInfo, ReplayInfo } from '@ord/core';
import {
  BEATMAP_SOURCES,
  EMPTY_FILTER,
  MOD_FILTER_ACRONYMS,
  RANGE_KEYS,
  RANGE_SPECS,
  activeConditions,
  clearCondition,
} from '../src/library/filter.ts';
import type { FilterConditionId, LibraryFilter, LibraryTab } from '../src/library/filter.ts';
import { buildIndex, difficultyKey } from '../src/library/library-index.ts';
import type { LibraryIndex } from '../src/library/library-index.ts';
import {
  BEATMAP_SORT_KEYS,
  DEFAULT_BEATMAP_SORT,
  DEFAULT_REPLAY_SORT,
  REPLAY_SORT_KEYS,
  queryBeatmaps,
  queryReplays,
} from '../src/library/query.ts';
import type {
  BeatmapResults,
  BeatmapSort,
  ReplayResults,
  ReplaySort,
} from '../src/library/query.ts';
import { filterFromSearch, formatSearch, parseSearch } from '../src/library/search-syntax.ts';
import type { ParsedSearch } from '../src/library/search-syntax.ts';
import { scrollToReveal, visibleRange } from '../src/library/virtual-list.ts';
import type { ListGeometry, VisibleRange } from '../src/library/virtual-list.ts';

describe('library filter constants', () => {
  it('describe every range consistently', () => {
    expect(Object.keys(RANGE_SPECS)).toEqual([...RANGE_KEYS]);
    for (const key of RANGE_KEYS) {
      const spec = RANGE_SPECS[key];
      expect(spec.min, key).toBeLessThan(spec.max);
      expect(spec.step, key).toBeGreaterThan(0);
      expect(Number.isInteger(spec.decimals), key).toBe(true);
      expect(Number.isInteger(Math.round((spec.max - spec.min) / spec.step)), key).toBe(true);
    }
  });

  it('have an empty filter that filters nothing and cannot be changed', () => {
    expect(Object.keys(EMPTY_FILTER.ranges)).toEqual([...RANGE_KEYS]);
    for (const key of RANGE_KEYS)
      expect(EMPTY_FILTER.ranges[key]).toEqual({ min: null, max: null });
    expect(EMPTY_FILTER).toMatchObject({
      text: '',
      difficultyName: '',
      sources: [],
      client: 'all',
      date: 'all',
      onlyWithReplays: false,
      mods: [],
      player: null,
    });
    expect(Object.isFrozen(EMPTY_FILTER)).toBe(true);
    expect(Object.isFrozen(EMPTY_FILTER.ranges)).toBe(true);
  });

  it('list sources and mods in the panel order', () => {
    expect(BEATMAP_SOURCES).toEqual(['stable', 'lazer', 'imported']);
    expect(MOD_FILTER_ACRONYMS[0]).toBe('NM');
  });

  it('sort by keys that include the defaults', () => {
    expect(BEATMAP_SORT_KEYS).toContain(DEFAULT_BEATMAP_SORT.key);
    expect(REPLAY_SORT_KEYS).toContain(DEFAULT_REPLAY_SORT.key);
  });
});

describe('difficulty keys', () => {
  it('tell apart the same MD5 in different sets', () => {
    expect(difficultyKey('stable:1', 'a')).not.toBe(difficultyKey('lazer:1', 'a'));
    expect(difficultyKey('stable:1', 'a')).toBe(difficultyKey('stable:1', 'a'));
  });
});

describe('library model signatures', () => {
  it('are fixed', () => {
    expectTypeOf(buildIndex).toEqualTypeOf<
      (sets: readonly BeatmapSetInfo[], replays: readonly ReplayInfo[]) => LibraryIndex
    >();
    expectTypeOf(queryBeatmaps).toEqualTypeOf<
      (index: LibraryIndex, filter: LibraryFilter, sort: BeatmapSort, now: number) => BeatmapResults
    >();
    expectTypeOf(queryReplays).toEqualTypeOf<
      (index: LibraryIndex, filter: LibraryFilter, sort: ReplaySort, now: number) => ReplayResults
    >();
    expectTypeOf(parseSearch).toEqualTypeOf<(input: string) => ParsedSearch>();
    expectTypeOf(filterFromSearch).toEqualTypeOf<
      (filter: LibraryFilter, parsed: ParsedSearch) => LibraryFilter
    >();
    expectTypeOf(formatSearch).toEqualTypeOf<(filter: LibraryFilter) => string>();
    expectTypeOf(activeConditions).toEqualTypeOf<
      (filter: LibraryFilter, tab: LibraryTab) => readonly FilterConditionId[]
    >();
    expectTypeOf(clearCondition).toEqualTypeOf<
      (filter: LibraryFilter, id: FilterConditionId) => LibraryFilter
    >();
    expectTypeOf(visibleRange).toEqualTypeOf<
      (
        count: number,
        geometry: ListGeometry,
        scrollTop: number,
        viewportHeight: number,
        overscan: number,
      ) => VisibleRange
    >();
    expectTypeOf(scrollToReveal).toEqualTypeOf<
      (index: number, geometry: ListGeometry, scrollTop: number, viewportHeight: number) => number
    >();
  });
});
