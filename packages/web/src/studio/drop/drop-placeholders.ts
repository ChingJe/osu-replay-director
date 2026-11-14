/**
 * Where the clips of files that were dropped on the timeline will go, for the places held for
 * them while they import: the tracks stand-ins of the files' known lengths land on (see
 * `placeStandIns`) are the tracks of the blocks.
 */

import type { ProjectMediaParams } from '@ord/core/edit';
import type { VideoScene } from '@ord/core';
import type { StudioState } from '../../project/studio-state.ts';
import { STAND_IN_FILE, placeStandIns } from './drop-stand-ins.ts';
import type { FilePlan } from './drop-stand-ins.ts';
import type { PendingBlock } from './pending-placements.ts';

/**
 * The blocks of each file (a block for its picture and one for each of its sound tracks), in the
 * order of `files`, when they are placed from `at` on `pointed` (or where the rules put them); an
 * empty list for each when the placing cannot be worked out.
 */
export function placeholderBlocks(
  state: StudioState,
  params: ProjectMediaParams,
  scene: VideoScene,
  files: readonly FilePlan[],
  pointed: string | null,
  at: number,
): PendingBlock[][] {
  const placing = placeStandIns(state, params, scene, files, pointed, at);
  if (!placing.ok) return files.map((): PendingBlock[] => []);
  const { before, after } = placing;
  const had = new Set([...before.video, ...before.audio].map((track) => track.id));
  const existing = (id: string): string | null => (had.has(id) ? id : null);
  const picture = after.video.find((track) =>
    track.clips.some((clip) => clip.kind === 'element' && clip.elementId === placing.element),
  );
  /** The sound track the sound clips of track `stream` went on; undefined when they went on none. */
  const soundTrack = (stream: number): string | null | undefined => {
    const track = after.audio.find((entry) =>
      entry.clips.some(
        (clip) =>
          clip.kind === 'media' &&
          clip.stream === stream &&
          (clip.source.kind === 'asset'
            ? clip.source.asset.sha256 === STAND_IN_FILE
            : clip.source.elementId === placing.element),
      ),
    );
    return track === undefined ? undefined : existing(track.id);
  };
  let cursor = Math.max(0, at);
  return files.map((file) => {
    const duration = file.durationMs;
    const blocks: PendingBlock[] = [];
    if (!file.sound && picture !== undefined) {
      blocks.push({ lane: 'video', track: existing(picture.id), start: cursor, duration });
    }
    for (let stream = 0; stream < file.soundTracks; stream++) {
      const track = soundTrack(stream);
      if (track !== undefined) blocks.push({ lane: 'audio', track, start: cursor, duration });
    }
    cursor += duration;
    return blocks;
  });
}
