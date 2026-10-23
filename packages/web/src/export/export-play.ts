/**
 * Loads the play of an export job, as the player would load it: the job's beatmap and skin from
 * the library, the replay (or Auto with the job's mods and cursor), the frames the engine is fed,
 * and one run of the whole play, which gives the play's events (sounds, fail), its final result
 * (the scenes) and the extent the program is cut from. The extent starts where the player
 * starts with the job's "skip intro" (`playbackStart`), so the video begins as the preview did.
 */

import {
  beatmapEndTime,
  buildProgram,
  clockRate,
  createGame,
  framesWithUpdates,
  recordPlay,
  skipTargetTime,
} from '@ord/core';
import type {
  ExportJob,
  Game,
  GameEvent,
  PlayExtent,
  ProgramTimeline,
  Replay,
  ReplayInfo,
} from '@ord/core';
import { call } from '../ipc.ts';
import { autoRules } from '../playback/auto-play.ts';
import { PlayLoadError, loadPlayData } from '../playback/load.ts';
import type { PlayTarget } from '../playback/load.ts';
import { playFrames, playRange } from '../playback/playback-setup.ts';
import type { PlayParts } from '../playback/playback-setup.ts';
import { loadReplay, replayRules } from '../playback/replay-source.ts';
import { playExtent, playbackStart } from '../playback/start-time.ts';
import { failTime } from '../playback/timeline-markers.ts';

export interface ExportPlay {
  readonly job: ExportJob;
  readonly target: PlayTarget;
  /** The replay's library entry; null for Auto. */
  readonly replayInfo: ReplayInfo | null;
  /** What sessions of the play are made from (see `createPlaySession`). */
  readonly play: PlayParts & { readonly replay: Replay | null };
  /** Every event of one run of the whole play, in order. */
  readonly events: readonly GameEvent[];
  /** The engine of that run, at its end (or at the fail). */
  readonly result: Game;
  readonly extent: PlayExtent;
  readonly timeline: ProgramTimeline;
}

/** The library's file name of the job's difficulty, and the set it is listed under. */
async function findDifficulty(job: ExportJob): Promise<{ setId: string; filename: string }> {
  const { setId, md5 } = job.source.beatmap;
  const sets = await call('library.listBeatmapSets', {});
  const set = sets.find((candidate) => candidate.id === setId || candidate.alsoIn?.includes(setId));
  const difficulty = set?.difficulties.find((candidate) => candidate.md5 === md5);
  if (!set || !difficulty) {
    throw new PlayLoadError('The beatmap of this export is no longer in the library.');
  }
  return { setId, filename: difficulty.filename };
}

async function findReplay(replayId: string, md5: string): Promise<ReplayInfo> {
  const replays = await call('library.listReplays', { beatmapMd5: md5 });
  const info = replays.find(
    (candidate) => candidate.id === replayId || candidate.alsoIn?.includes(replayId),
  );
  if (!info) throw new PlayLoadError('The replay of this export is no longer in the library.');
  return info;
}

/** Loads the job's play and builds its program. Throws `PlayLoadError` or an IPC error. */
export async function loadExportPlay(job: ExportJob): Promise<ExportPlay> {
  const { source, look } = job;
  const { setId, filename } = await findDifficulty(job);
  const target: PlayTarget = { setId, filename, skinId: look.skinId };
  const replayInfo =
    source.kind === 'replay' ? await findReplay(source.replayId, source.beatmap.md5) : null;
  const replay = replayInfo === null ? null : await loadReplay(replayInfo);
  const rules = source.kind === 'auto' ? autoRules(source.mods) : replayRules(replay!);
  const data = await loadPlayData(target, rules.mods);
  const { startTime } = playRange(data, rules);
  const { frames, keyFrames } = playFrames(
    data.beatmap,
    source.kind === 'auto' ? { auto: source.cursor } : { replay: replay! },
    rules,
    false,
  );
  const play = { data, rules, replay, frames, keyFrames, startTime };

  // One run of the whole play, as a session makes when it is created.
  const first = replay === null ? undefined : frames[0]?.position;
  const result = createGame(data.beatmap, { rules, ...(first ? { cursor: first } : {}) });
  const { events } = recordPlay(result, framesWithUpdates(frames, result.rules.updates));

  const start = playbackStart(startTime, skipTargetTime(data.beatmap), look.skipIntro ?? true);
  const extent = playExtent(
    start,
    beatmapEndTime(data.beatmap, rules),
    failTime(events),
    clockRate(rules.mods),
  );
  let timeline: ProgramTimeline;
  try {
    timeline = buildProgram(job.program, extent);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new PlayLoadError('None of the segments of this export is in the play.');
  }
  return { job, target, replayInfo, play, events, result, extent, timeline };
}
