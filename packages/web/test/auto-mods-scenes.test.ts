/**
 * What the cards, the thumbnail and the leaderboards of an Auto play are made from follows the
 * mods the playback was loaded with: after the studio applies other mods and the playback loads
 * again, the scene data (player card, results card, thumbnail) has the new mods and the settings
 * under them, and the board a `Mods: Same as replay` leaderboard asks for names them.
 */
import { describe, expect, it } from 'vitest';
import { createGame, framesWithUpdates, parseBeatmap, processBeatmap, recordPlay } from '@ord/core';
import type { AppliedMod, NormalizedAutoCursor } from '@ord/core';
import { NATURAL_TUNING_DEFAULTS } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { playSceneInput } from '../src/export/scene-play.ts';
import { autoFrames } from '../src/playback/auto-frames.ts';
import { autoRules } from '../src/playback/auto-play.ts';
import type { PlayData } from '../src/playback/load.ts';

const MAP = osuFile({
  difficulty: { HPDrainRate: 5, CircleSize: 4, OverallDifficulty: 8, ApproachRate: 9 },
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,1000,1,0,0:0:0:0:',
    '200,100,4000,1,0,0:0:0:0:',
    '300,100,8000,1,0,0:0:0:0:',
    '256,192,12000,1,0,0:0:0:0:',
  ],
});
const PARSED = parseBeatmap(MAP, 'stable');
const CURSOR = {
  style: 'lazer',
  keys: 'single',
  seed: 1,
  tuning: NATURAL_TUNING_DEFAULTS,
} as unknown as NormalizedAutoCursor;

/** The scenes' play and beatmap parts of an Auto play with `mods`, as the playback built them. */
function sceneInputFor(mods: readonly AppliedMod[]) {
  const rules = autoRules(mods);
  const beatmap = processBeatmap(PARSED, { mods: rules.mods });
  const game = createGame(beatmap, { rules });
  recordPlay(game, framesWithUpdates(autoFrames(beatmap, CURSOR, rules.mods), game.rules.updates));
  const data = { parsed: PARSED, beatmap, backgroundUrl: null } as unknown as PlayData;
  return playSceneInput({ play: { data, rules, replay: null }, result: game });
}

describe('the scene data of an Auto play', () => {
  const plain = sceneInputFor([]);
  const modded = sceneInputFor([
    { acronym: 'HD' },
    { acronym: 'DT', settings: { speed_change: 1.3 } },
  ]);

  it('names the mods of the play, for the player card, the results card and the thumbnail', () => {
    expect(plain.play.mods).toEqual([]);
    expect(modded.play.mods.map((mod) => (typeof mod === 'string' ? mod : mod.acronym))).toEqual([
      'HD',
      'DT',
    ]);
  });

  it('has the settings, tempo and length under the new speed', () => {
    expect(modded.beatmap.bpm.main).toBeCloseTo(plain.beatmap.bpm.main * 1.3, 6);
    expect(modded.beatmap.lengthMs).toBeCloseTo(plain.beatmap.lengthMs / 1.3, 6);
    expect(modded.beatmap.arMs).toBeCloseTo(plain.beatmap.arMs / 1.3, 6);
    // What the file says stays.
    expect(modded.beatmap.base).toEqual(plain.beatmap.base);
  });
});
