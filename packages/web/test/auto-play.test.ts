import { describe, expect, it } from 'vitest';
import { createGame, framesWithUpdates, parseBeatmap, processBeatmap, recordPlay } from '@ord/core';
import type { AppliedMod, NormalizedAutoCursor } from '@ord/core';
import { NATURAL_TUNING_DEFAULTS } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { autoFrames } from '../src/playback/auto-frames.ts';
import { autoModsText, autoRules } from '../src/playback/auto-play.ts';
import { normalizeAutoMods } from '../src/library/auto-mods.ts';

/** A synthetic map: a 1/4 stream at 180 BPM, jumps, a slider with repeats and ticks, a spinner. */
const MAP = osuFile({
  difficulty: { OverallDifficulty: 9, ApproachRate: 9.5, SliderTickRate: 2 },
  timingPoints: ['0,333.333333333333,4,2,0,100,1,0'],
  hitObjects: [
    ...Array.from(
      { length: 8 },
      (_, k) => `${120 + k * 30},${200 - (k % 2) * 20},${1000 + Math.round(k * 83.333)},1,0`,
    ),
    '40,40,1833,5,0',
    '470,340,2000,1,0',
    '100,192,2667,6,0,L|300:192,3,200',
    '256,192,5000,12,0,6500',
    '200,100,7000,5,0',
  ],
});

const CURSOR: NormalizedAutoCursor = {
  style: 'natural',
  keys: 'hybrid',
  seed: 1,
  tuning: NATURAL_TUNING_DEFAULTS,
};

describe('Auto with its mods', () => {
  // Every mod Auto offers, at the ends of the speed ranges, and some combinations.
  const choices: unknown[][] = [
    [],
    [{ acronym: 'EZ' }],
    [{ acronym: 'HR' }, { acronym: 'HD' }],
    [{ acronym: 'NF' }, { acronym: 'FL' }],
    [{ acronym: 'DT', settings: { speed_change: 2 } }, { acronym: 'HR' }],
    [{ acronym: 'DT', settings: { speed_change: 1.01 } }],
    [{ acronym: 'NC' }, { acronym: 'EZ' }],
    [{ acronym: 'HT', settings: { speed_change: 0.5 } }],
    [{ acronym: 'HT', settings: { speed_change: 0.99 } }, { acronym: 'HR' }],
  ];
  for (const choice of choices) {
    const mods = normalizeAutoMods(choice);
    it(`gets every object a 300 and the full combo with ${autoModsText(mods)}`, () => {
      const rules = autoRules(mods);
      const beatmap = processBeatmap(parseBeatmap(MAP, rules.client), { mods: rules.mods });
      const game = createGame(beatmap, { rules });
      const frames = autoFrames(beatmap, CURSOR, rules.mods);
      const { events } = recordPlay(game, framesWithUpdates(frames, game.rules.updates));
      expect(game.counts).toEqual({
        count300: beatmap.hitObjects.length,
        count100: 0,
        count50: 0,
        countMiss: 0,
      });
      expect(game.maxCombo).toBe(beatmap.maxCombo);
      expect(events.some((event) => event.type === 'comboBreak')).toBe(false);
    });
  }

  it("plays by stable's rules with the mods' clock rate", () => {
    const mods: AppliedMod[] = [{ acronym: 'DT', settings: { speed_change: 1.75 } }];
    const rules = autoRules(mods);
    expect(rules.client).toBe('stable');
    const beatmap = processBeatmap(parseBeatmap(MAP, rules.client), { mods: rules.mods });
    expect(createGame(beatmap, { rules }).clockRate).toBe(1.75);
  });

  it('names the mods and the speed', () => {
    expect(autoModsText([])).toBe('No mods');
    expect(autoModsText(normalizeAutoMods([{ acronym: 'HR' }, { acronym: 'HD' }]))).toBe('+HDHR');
    expect(
      autoModsText(normalizeAutoMods(['HR', 'DT', 'HD'].map((acronym) => ({ acronym })))),
    ).toBe('+HDDTHR 1.50×');
    expect(autoModsText(normalizeAutoMods([{ acronym: 'DT' }, { acronym: 'HD' }]))).toBe(
      '+HDDT 1.50×',
    );
    expect(
      autoModsText(normalizeAutoMods([{ acronym: 'NC', settings: { speed_change: 1.2 } }])),
    ).toBe('+NC 1.20×');
    expect(autoModsText(normalizeAutoMods([{ acronym: 'HT' }]))).toBe('+HT 0.75×');
  });
});
