/**
 * Loads the play of an export job, as the player would load it: the job's beatmap and skin from
 * the library, the replay (or Auto with the job's mods and cursor), the frames the engine is fed,
 * and one run of the whole play, which gives the play's events (sounds, fail), its final result
 * (the scenes) and the extent the job's time line is cut from. The extent starts where the player
 * starts with the job's "skip intro" (`playbackStart`), so the video begins as the preview did.
 */

import {
  beatmapEndTime,
  clockRate,
  failTime,
  findListed,
  framesWithUpdates,
  jobDifficulty,
  lazyStandardisedScores,
  recordPlay,
  skipTargetTime,
} from '@ord/core';
import type {
  ExportJob,
  Game,
  GameEvent,
  PlayExtent,
  PlayRecord,
  Replay,
  ReplayInfo,
  ValueEntry,
} from '@ord/core';
import type { PlayFacts, PlayfieldLook } from '@ord/core/edit';
import { cursorPathOf, playAppearances } from '@ord/core/edit';
import { call } from '../ipc.ts';
import { autoRules } from '../playback/auto-play.ts';
import { PlayLoadError, loadPlayData } from '../playback/load.ts';
import type { PlayTarget } from '../playback/load.ts';
import { createPlayGame, playFrames, playRange } from '../playback/playback-setup.ts';
import type { PlayParts } from '../playback/playback-setup.ts';
import { loadReplay, replayRules } from '../playback/replay-source.ts';
import { playExtent, playbackStart } from '../playback/start-time.ts';
import { decidedAtOf, storyboardFactsOf } from './play-facts.ts';

export interface ExportPlay {
  readonly job: PlaySpec;
  readonly target: PlayTarget;
  /** The replay's library entry; null for Auto. */
  readonly replayInfo: ReplayInfo | null;
  /** What sessions of the play are made from (see `createPlaySession`). */
  readonly play: PlayParts & { readonly replay: Replay | null };
  /** Every event of one run of the whole play, in order. */
  readonly events: readonly GameEvent[];
  /** The record of that run (what the HUD and the storyboard's Pass and Fail layers read). */
  readonly record: PlayRecord;
  /** The engine of that run, at its end (or at the fail). */
  readonly result: Game;
  /** The play's score out of a million over time, as a session works it out. */
  readonly standardisedScores: () => readonly ValueEntry[];
  /** The play's extent and speed: what the job's time line is cut from. */
  readonly extent: PlayExtent;
}

/**
 * What loading a job's play reads of it: what is played, and the look the play is loaded with
 * (the video's first playfield's: the plays of other skins are loaded by `PlayGames`).
 */
export interface PlaySpec {
  readonly source: ExportJob['source'];
  readonly look: PlayfieldLook;
}

/** What of a loaded play another one of the same difficulty takes instead of loading it again. */
export interface PlayBeside {
  readonly target: Pick<PlayTarget, 'setId' | 'filename'>;
  readonly play: Pick<PlayParts, 'data'>;
}

/** The library's file name of the job's difficulty, and the set it is listed under. */
async function findDifficulty(job: PlaySpec): Promise<{ setId: string; filename: string }> {
  const { setId } = job.source.beatmap;
  const sets = await call('library.listBeatmapSets', {});
  const difficulty = jobDifficulty(job, sets);
  if (!difficulty) {
    throw new PlayLoadError('The beatmap of this export is no longer in the library.');
  }
  return { setId, filename: difficulty.filename };
}

async function findReplay(replayId: string, md5: string): Promise<ReplayInfo> {
  const replays = await call('library.listReplays', { beatmapMd5: md5 });
  const info = findListed(replays, replayId);
  if (!info) throw new PlayLoadError('The replay of this export is no longer in the library.');
  return info;
}

/**
 * Loads the job's play. Throws `PlayLoadError` or an IPC error. `beside`: another play of the same
 * difficulty, whose files are taken instead of loaded again.
 */
export async function loadExportPlay(job: PlaySpec, beside?: PlayBeside): Promise<ExportPlay> {
  const { source, look } = job;
  const { setId, filename } = beside?.target ?? (await findDifficulty(job));
  const target: PlayTarget = { setId, filename, skinId: look.skinId };
  const replayInfo =
    source.kind === 'replay' ? await findReplay(source.replayId, source.beatmap.md5) : null;
  const replay = replayInfo === null ? null : await loadReplay(replayInfo);
  const rules = source.kind === 'auto' ? autoRules(source.mods) : replayRules(replay!);
  const data = await loadPlayData(target, rules, look, beside?.play.data);
  const { startTime } = playRange(data, rules);
  const { frames, keyFrames } = playFrames(
    data.beatmap,
    source.kind === 'auto' ? { auto: source.cursor } : { replay: replay! },
    rules,
    false,
  );
  const play = { data, rules, replay, frames, keyFrames, startTime };

  // One run of the whole play, as a session makes when it is created.
  const result = createPlayGame(play);
  const { events, record } = recordPlay(result, framesWithUpdates(frames, result.rules.updates));

  const start = playbackStart(startTime, skipTargetTime(data.beatmap), source.skipIntro);
  const extent = playExtent(
    start,
    beatmapEndTime(data.beatmap, rules),
    failTime(events),
    clockRate(rules.mods),
  );
  const standardisedScores = lazyStandardisedScores({
    rules: result.rules,
    beatmap: data.beatmap,
    events,
  });
  return { job, target, replayInfo, play, events, record, result, standardisedScores, extent };
}

/**
 * The facts of a loaded play for a job made without its song decoded: the song is taken to be as
 * long as the play (only the music of new cards reads it), and the elements seen only at times
 * have theirs from the beatmap as the player works them out.
 */
export function exportPlayFacts(
  played: Pick<ExportPlay, 'extent' | 'play' | 'record' | 'events'>,
): PlayFacts {
  const { extent, play } = played;
  return {
    play: extent,
    previewTime: play.data.parsed.general.previewTime,
    songLength: Math.max(1, extent.end),
    songOffsetMs: play.data.manifest.songOffsetMs,
    appears: playAppearances(play.data.beatmap, play.startTime, extent.clockRate),
    ...decidedAtOf(played.record),
    // As the studio's facts have them: a new project's storyboard clip is offered on them.
    ...storyboardFactsOf(play.data, played.record, played.events),
    cursor: cursorPathOf(play.frames),
  };
}
