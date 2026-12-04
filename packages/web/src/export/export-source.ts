/**
 * What an export of the playback on screen plays: this replay, or Auto as the project has it (the
 * project's intro skip is added to it when the job is made).
 */

import { localUtcOffset } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import type { ExportJobSource } from './build-job.ts';
import { call } from '../ipc.ts';
import type { AutoSettings } from '../prefs/prefs.ts';
import type { PlayTarget } from '../playback/load.ts';

/**
 * `playedAt` is the play's date (Auto's: when its playback was loaded, as its preview and
 * thumbnail show it), written in this computer's zone wherever the video is made. `auto` is the
 * project's Auto play (the settings are not read): it is null only for the project of a replay.
 */
export async function exportSourceOf(
  { target, replay }: { readonly target: PlayTarget; readonly replay: ReplayInfo | null },
  playedAt: number,
  auto: AutoSettings | null,
): Promise<ExportJobSource> {
  let md5 = replay?.beatmapMd5 ?? null;
  if (md5 === null) {
    const sets = await call('library.listBeatmapSets', {});
    const set = sets.find((candidate) => candidate.id === target.setId);
    md5 = set?.difficulties.find((d) => d.filename === target.filename)?.md5 ?? null;
  }
  if (md5 === null) throw new Error('This difficulty is not in the library.');
  const beatmap = { setId: target.setId, md5 };
  const utcOffset = localUtcOffset(playedAt);
  if (replay) return { kind: 'replay', replayId: replay.id, beatmap, utcOffset };
  if (auto === null) throw new Error('The project of an Auto play has no Auto settings.');
  return {
    kind: 'auto',
    beatmap,
    mods: [...auto.mods],
    cursor: auto.cursor,
    playedAt,
    utcOffset,
  };
}
