/** When the facts of a play say that it has its result. */
import { parseBeatmap, processBeatmap } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { playFactsOf } from '../src/export/play-facts.ts';
import type { PlayData } from '../src/playback/load.ts';
import { autoRules } from '../src/playback/auto-play.ts';

const PARSED = parseBeatmap(
  osuFile({
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects: ['100,100,3000,1,0,0:0:0:0:', '200,100,6000,1,0,0:0:0:0:'],
  }),
  'stable',
);
const SOURCE = {
  data: {
    parsed: PARSED,
    beatmap: processBeatmap(PARSED, { mods: [] }),
    manifest: {},
  } as unknown as PlayData,
  rules: autoRules([]),
  startTime: 0,
  songLength: 90_000,
};
const recordEnding = (endTime: number | null) => ({ health: [], initialHealth: 1, endTime });

describe('the facts of a play', () => {
  it('have the time of its last judgement, where the run got that far', () => {
    expect(playFactsOf(SOURCE, false, null, recordEnding(6012)).decidedAt).toBe(6012);
    expect(playFactsOf(SOURCE, false, null, recordEnding(null))).not.toHaveProperty('decidedAt');
    expect(playFactsOf(SOURCE, false, null)).not.toHaveProperty('decidedAt');
  });
});
