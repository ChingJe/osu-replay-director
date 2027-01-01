/**
 * What the scenes show of an export's play (`SceneDataInput` without the online parts): the
 * replay's header (player, date), the beatmap's metadata and its settings under the play's mods
 * and rate, and the result of one run of the whole play (at its end, or at the fail).
 */

import {
  beatmapTempo,
  circleRadius,
  clockRate,
  lastObjectEnd,
  playableLength,
  replayGradeOf,
  unstableRate,
} from '@ord/core';
import type { Game, Replay, SceneData } from '@ord/core';
import type { SceneDataInput } from '../scenes/build-scene-data.ts';
import type { ExportPlay } from './export-play.ts';

/** The play and beatmap parts of a play's scene data, and when it was set. */
export function playSceneInput(
  loaded: {
    readonly play: Pick<ExportPlay['play'], 'data' | 'rules' | 'replay'>;
    readonly result: ExportPlay['result'];
    /** The record of the run, which its unstable rate is from; absent: not known. */
    readonly record?: ExportPlay['record'];
  },
  /** The zone the play's date is written in (the export job's); local time when null. */
  utcOffset: number | null = null,
): Pick<SceneDataInput, 'play' | 'beatmap' | 'playedAt' | 'utcOffset'> {
  const { play, result, record } = loaded;
  const { data, rules, replay } = play;
  const { beatmap, parsed } = data;
  const rate = clockRate(rules.mods);
  const difficulty = beatmap.difficulty;
  const objects = beatmap.hitObjects;
  const first = objects[0]?.time ?? 0;
  const last = lastObjectEnd(objects);
  // The play's mods do not move its objects in time: `last` is the unmodded one.
  const tempo = beatmapTempo(parsed.timingPoints, last);
  const heard = (bpm: number | null): number => (bpm ?? 0) * rate;
  // The beatmap's own settings, tempo and length: what the file says, before the play's mods.
  const file = beatmap.baseDifficulty;
  return {
    playedAt: replay?.timestamp ?? null,
    utcOffset,
    beatmap: {
      title: parsed.metadata.title,
      artist: parsed.metadata.artist,
      version: parsed.metadata.version,
      creator: parsed.metadata.creator,
      base: {
        cs: file.circleSize,
        ar: file.approachRate,
        od: file.overallDifficulty,
        hp: file.hpDrainRate,
        bpm: { main: tempo.main ?? 0, min: tempo.min ?? 0, max: tempo.max ?? 0 },
        lengthMs: playableLength(first, last),
      },
      cs: difficulty.circleSize,
      ar: difficulty.approachRate,
      od: difficulty.overallDifficulty,
      hp: difficulty.hpDrainRate,
      arMs: difficulty.preempt / rate,
      odMs: rules.hitWindows(difficulty).hit300 / rate,
      csPx: circleRadius(difficulty.circleSize),
      bpm: { main: heard(tempo.main), min: heard(tempo.min), max: heard(tempo.max) },
      lengthMs: playableLength(first, last) / rate,
      backgroundUrl: data.backgroundUrl,
    },
    play: {
      ...playResult(result, replay, {
        client: rules.client,
        mods: [...rules.mods],
        // Auto has no replay file: this is not guessed from a name.
        auto: replay === null,
      }),
      unstableRate: record === undefined ? null : unstableRate(record, Number.POSITIVE_INFINITY),
    },
  };
}

/**
 * The score the results show: the one the replay's header records, as the game that played it
 * showed it, when the file has one; else the run's own total. The run's total can differ from the
 * game's by a few points in a long play (the HUD's running total is the run's); the header is the
 * play's own score.
 */
function resultScore(replay: Pick<Replay, 'score'> | null, game: Pick<Game, 'score'>): number {
  return replay !== null && replay.score > 0 ? replay.score : game.score;
}

/** The result of the run (`game` at its end). */
function playResult(
  game: Game,
  replay: Pick<Replay, 'score'> | null,
  rest: Pick<SceneData['play'], 'client' | 'mods' | 'auto'>,
): SceneDataInput['play'] {
  return {
    ...rest,
    score: resultScore(replay, game),
    accuracy: game.accuracy,
    maxCombo: game.maxCombo,
    counts: game.counts,
    grade: replayGradeOf(game.grade),
  };
}
