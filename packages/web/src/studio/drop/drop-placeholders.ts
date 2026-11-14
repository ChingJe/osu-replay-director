/**
 * Where the clips of files that were dropped on the timeline will go, for the places held for
 * them while they import: the files are placed as stand-ins of their known lengths on a copy of
 * the project (the same `placeMedia` the real placing uses), and the tracks the stand-ins landed
 * on are the tracks of the blocks.
 */

import { applyEdit } from '@ord/core/edit';
import type { FileItem, MediaItem, ProjectMediaParams } from '@ord/core/edit';
import { MIN_CLIP_MS } from '@ord/core/edit';
import type { VideoScene } from '@ord/core';
import { addCustomElement } from '../../project/layout-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { PendingBlock } from './pending-placements.ts';

/** What is known of a dropped file before it is imported. */
export interface FilePlan {
  readonly sound: boolean;
  /** How long it lasts on the timeline, ms. */
  readonly durationMs: number;
  /** How many sound tracks it brings (a sound file brings one). */
  readonly soundTracks: number;
}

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
  const base = state.committed;
  const added = addCustomElement(base.layout, 'video', scene);
  const none = files.map((): PendingBlock[] => []);
  if (added === null) return none;
  const items: FileItem[] = files.map((file) => {
    const duration = Math.max(MIN_CLIP_MS, file.durationMs);
    const sounds = Array.from({ length: file.soundTracks }, (_, stream) => ({ stream }));
    return file.sound
      ? {
          kind: 'sound',
          asset: { sha256: '0'.repeat(64), type: 'wav', name: 'sound' },
          inPoint: 0,
          duration,
          sounds,
        }
      : { kind: 'element', elementId: added.id, inPoint: 0, duration, sounds };
  });
  if (items.length === 0) return none;
  const item: MediaItem = items.length === 1 ? items[0]! : { kind: 'row', items };
  const result = applyEdit(
    base.timeline,
    added.layout,
    { op: 'placeMedia', item, at, track: pointed, params },
    state.editContext(),
  );
  if (!result.ok) return none;
  const had = new Set([...base.timeline.video, ...base.timeline.audio].map((track) => track.id));
  const existing = (id: string): string | null => (had.has(id) ? id : null);
  const picture = result.timeline.video.find((track) =>
    track.clips.some((clip) => clip.kind === 'element' && clip.elementId === added.id),
  );
  /** The sound track the sound clips of track `stream` went on. */
  const soundTrack = (stream: number): string | null | undefined => {
    const track = result.timeline.audio.find((entry) =>
      entry.clips.some(
        (clip) =>
          clip.kind === 'media' &&
          clip.stream === stream &&
          (clip.source.kind === 'asset'
            ? clip.source.asset.sha256 === '0'.repeat(64)
            : clip.source.elementId === added.id),
      ),
    );
    return track === undefined ? undefined : existing(track.id);
  };
  let cursor = Math.max(0, at);
  return files.map((file, index) => {
    const duration = items[index]!.duration;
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
