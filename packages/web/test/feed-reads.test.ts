/** Which elements draw something of the widgets' sources, so that a saved frame waits for them. */
import { describe, expect, it } from 'vitest';
import type { HitWindows, OptionValues, Value } from '@ord/core';
import { PLAY_VALUES, readsFeed } from '../src/render/pack/feed-reads.ts';
import { packSourceOf } from '../src/render/pack/installed-packs.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import type { HudState } from '../src/render/types.ts';

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };

/** Throws when anything of it is read. */
const untouchable = new Proxy(
  {},
  {
    get: (_, name) => {
      throw new Error(`The sources were read: ${String(name)}`);
    },
  },
);

const STATE = {
  client: 'stable',
  accuracy: 1,
  countdown: null,
  keys: { labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  keyHistory: { clockRate: 1.5, presses: [[], []], used: [] },
  hitError: { unstableRate: null, average: 0, marks: [] },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
  widgets: untouchable,
  widgetSources: untouchable,
} as unknown as HudState;

describe('what an element reads of the sources', () => {
  it('is nothing for the values the play gives alone', () => {
    const into = new Map<string, Value>();
    readPackValues(into, [...PLAY_VALUES], STATE, WINDOWS, 1000, null);
    expect([...into.keys()]).toEqual([...PLAY_VALUES]);
    expect(() => readPackValues(into, ['stars'], STATE, WINDOWS, 1000, null)).toThrow('were read');
  });

  it.each<[string, OptionValues, boolean, boolean]>([
    ['builtin:score.classic', {}, true, false],
    ['builtin:score.classic', {}, false, true],
    ['builtin:combo.classic', {}, true, false],
    ['builtin:pp.classic', {}, true, true],
    ['builtin:leaderboard.classic', {}, true, true],
    ['builtin:mapInfo.broadcast', {}, true, true],
    ['builtin:text.plain', { text: 'Hello' }, false, false],
    ['builtin:text.plain', { text: '{title}' }, false, true],
    ['builtin:image.plain', {}, false, false],
  ])('%s with %j, of the replay: %s, reads them: %s', (id, options, replay, expected) => {
    expect(readsFeed(packSourceOf(id)!, options, replay)).toBe(expected);
  });
});
