import { describe, expect, it } from 'vitest';
import {
  STATUS_TEXT,
  outcomeText,
  playOutcome,
  statusKind,
  statusToken,
  statusTokens,
} from '../src/text-status.ts';
import type { StatusFacts } from '../src/text-status.ts';
import { resultOf } from '../src/thumbnail/thumbnail-result.ts';

const facts = (change: Partial<StatusFacts>): StatusFacts => ({
  rank: null,
  topPlay: null,
  misses: null,
  sliderBreaks: null,
  ...change,
});

describe('the status words', () => {
  it('are the texts the facts are written with', () => {
    expect(STATUS_TEXT).toEqual({
      first: '#1',
      topPlay: 'NEW TOP PLAY',
      fc: 'FC',
      failed: 'FAILED',
    });
    expect(statusTokens(facts({ rank: 1, topPlay: true, misses: 0 }))).toEqual([
      STATUS_TEXT.first,
      STATUS_TEXT.topPlay,
      STATUS_TEXT.fc,
    ]);
    expect(statusToken(facts({ misses: 0, failed: true }))).toBe(STATUS_TEXT.failed);
  });

  it('give every kind from the same table', () => {
    expect(statusKind(STATUS_TEXT.first)).toBe('first');
    expect(statusKind(STATUS_TEXT.topPlay)).toBe('topPlay');
    expect(statusKind(STATUS_TEXT.fc)).toBe('fc');
    expect(statusKind(STATUS_TEXT.failed)).toBe('miss');
    expect(statusKind('1 MISS')).toBe('miss');
    expect(statusKind('3 SLIDER BREAKS')).toBe('miss');
    expect(statusKind('NOTFAILED')).toBeNull();
    expect(statusKind('')).toBeNull();
  });
});

describe('how a play went', () => {
  it('counts the misses first, then the slider breaks, then a full combo', () => {
    expect(playOutcome(2, 1)).toEqual({ kind: 'miss', misses: 2, sliderBreaks: 1 });
    expect(playOutcome(0, 3)).toEqual({ kind: 'sb', misses: 0, sliderBreaks: 3 });
    expect(playOutcome(null, 3)).toEqual({ kind: 'sb', misses: 0, sliderBreaks: 3 });
    expect(playOutcome(0, 0)).toEqual({ kind: 'fc', misses: 0, sliderBreaks: 0 });
    expect(playOutcome(0, null)).toEqual({ kind: 'fc', misses: 0, sliderBreaks: 0 });
  });

  it('is nothing where the data does not tell, and for a failed play with nothing to say', () => {
    expect(playOutcome(null, null)).toBeNull();
    expect(playOutcome(null, 0)).toBeNull();
    expect(playOutcome(0, 0, true)).toBeNull();
    expect(playOutcome(2, 0, true)?.kind).toBe('miss');
    expect(playOutcome(0, 1, true)?.kind).toBe('sb');
  });

  it('is told in words and in the thumbnail result by the same rule', () => {
    const cases: [number | null, number | null, boolean][] = [];
    for (const misses of [null, 0, 1, 5]) {
      for (const breaks of [null, 0, 1, 2]) {
        for (const failed of [false, true]) cases.push([misses, breaks, failed]);
      }
    }
    for (const [misses, breaks, failed] of cases) {
      const words = outcomeText(facts({ misses, sliderBreaks: breaks, failed }));
      const result = resultOf(misses, breaks, failed);
      expect(words === null, `${misses} ${breaks} ${failed}`).toBe(result === null);
      expect(words === STATUS_TEXT.fc, `${misses} ${breaks} ${failed}`).toBe(result?.kind === 'fc');
    }
  });

  it('writes one and several of each count', () => {
    expect(outcomeText(facts({ misses: 1 }))).toBe('1 MISS');
    expect(outcomeText(facts({ misses: 2 }))).toBe('2 MISSES');
    expect(outcomeText(facts({ misses: 0, sliderBreaks: 1 }))).toBe('1 SLIDER BREAK');
    expect(outcomeText(facts({ misses: 0, sliderBreaks: 2 }))).toBe('2 SLIDER BREAKS');
  });
});
