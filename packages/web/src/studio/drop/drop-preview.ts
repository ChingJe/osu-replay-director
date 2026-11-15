/**
 * Where files dragged over the timeline would be placed, worked out by placing stand-ins for them
 * on a copy of the project (`placeMedia` returns a new time line and changes nothing), so that what
 * the mark says is what the drop will do. The lengths of the files are not known yet: every stand-in
 * lasts {@link STAND_IN_MS}, and a sound is taken to have one sound track.
 */

import type { VideoScene } from '@ord/core';
import type { StudioState } from '../../project/studio-state.ts';
import { clipDuration } from '@ord/core/edit';
import type { AudioClip, EditTimeline, ProjectMediaParams, VideoClip } from '@ord/core/edit';
import { formatClock } from '../../ui/time-format.ts';
import { trackLabel } from '../timeline/model.ts';
import type { DraggedKind } from './drop-kinds.ts';
import type { PendingBlock } from './pending-placements.ts';
import { placeStandIns } from './drop-stand-ins.ts';

/** How long the stand-in of a file lasts, ms (also the width of the block shown on the track). */
export const STAND_IN_MS = 5000;

/** What the mark on the timeline shows. */
export type TimelineDropPreview =
  | {
      readonly ok: true;
      /** The sentence of the label: "Place on V2 at 0:41.20". */
      readonly text: string;
      /** Where the first clip goes: an existing track, or null for a new one. */
      readonly track: string | null;
      /** The first clip goes on a track made for it. */
      readonly newTrack: boolean;
      /** Every clip the drop makes (the picture and the sound clips of a video): where and how long. */
      readonly blocks: readonly PendingBlock[];
    }
  | { readonly ok: false; readonly text: string };

/** What the preview needs of the studio at the moment. */
export interface DropPreviewInput {
  readonly state: StudioState;
  readonly params: ProjectMediaParams;
  /** The scene the monitor shows (the stand-in picture is an element of it). */
  readonly scene: VideoScene;
  readonly kinds: readonly DraggedKind[];
  /** The track under the pointer; null when the pointer is not over one. */
  readonly pointed: string | null;
  /** The video time under the pointer, on a frame, ms. */
  readonly at: number;
}

/** The word for where a new track goes: "above V4", "below A2", "at the bottom". */
function newTrackWhere(kind: 'video' | 'audio', index: number, count: number): string {
  if (kind === 'video')
    return index === 0 ? 'at the bottom' : `above ${trackLabel('video', index - 1)}`;
  return index === 0
    ? 'at the top'
    : index >= count
      ? 'at the end'
      : `below ${trackLabel('audio', index - 1)}`;
}

/** What is said when the track under the pointer is not the one the clips go on. */
function whyNotPointed(state: StudioState, pointed: string): string {
  const { timeline } = state.committed;
  for (const kind of ['video', 'audio'] as const) {
    const list = kind === 'video' ? timeline.video : timeline.audio;
    const index = list.findIndex((track) => track.id === pointed);
    if (index < 0) continue;
    const label = trackLabel(kind, index);
    return list[index]!.locked ? `${label} is locked → ` : `${label} is busy there → `;
  }
  return '';
}

/**
 * What a drop of `files` file(s) at `at` on `pointed` makes, read from the time line before it and
 * the one after it (worked out by the same edit the drop makes): the label with the track of the
 * first clip, and a block for each clip made. `first` is the clip the label names, else the first
 * clip made.
 */
export function previewPlacing(
  state: StudioState,
  before: EditTimeline,
  after: EditTimeline,
  first: string | undefined,
  pointed: string | null,
  at: number,
  files: number,
): TimelineDropPreview {
  const had = new Set([...before.video, ...before.audio].flatMap((t) => t.clips.map((c) => c.id)));
  const rate = after.clockRate;
  const made = (kind: 'video' | 'audio') =>
    (kind === 'video' ? after.video : after.audio).flatMap((track) =>
      track.clips
        .filter((clip) => !had.has(clip.id))
        .map((clip) => ({ clip: clip as VideoClip | AudioClip, track, kind })),
    );
  const clips = [...made('video'), ...made('audio')];
  const named = clips.find((entry) => entry.clip.id === first) ?? clips[0];
  if (named === undefined) return { ok: false, text: 'Nothing to place' };
  const kind = named.kind;
  const list = kind === 'video' ? after.video : after.audio;
  const existing = new Set([...before.video, ...before.audio].map((track) => track.id));
  const isNew = !existing.has(named.track.id);
  const where = isNew
    ? `a new track ${newTrackWhere(kind, list.indexOf(named.track as never), list.length)}`
    : trackLabel(kind, list.indexOf(named.track as never));
  const why = pointed !== null && named.track.id !== pointed ? whyNotPointed(state, pointed) : '';
  const time = formatClock(at);
  const text =
    files > 1
      ? `${why}Place ${files} files in a row on ${where} from ${time}`
      : `${why}Place on ${where} at ${time}`;
  return {
    ok: true,
    text,
    track: isNew ? null : named.track.id,
    newTrack: isNew,
    blocks: clips.map(({ clip, track, kind: lane }) => ({
      lane,
      track: existing.has(track.id) ? track.id : null,
      start: clip.start,
      duration: clipDuration(clip, rate),
    })),
  };
}

/**
 * Where `kinds` would be placed from `at`: the track of the first clip and the sentence for the
 * label, for files whose lengths are not known (every one is a stand-in of {@link STAND_IN_MS}).
 * Never changes the project.
 */
export function previewTimelineDrop(input: DropPreviewInput): TimelineDropPreview {
  const { state, kinds } = input;
  const placing = placeStandIns(
    state,
    input.params,
    input.scene,
    kinds.map((kind) => ({
      sound: kind === 'sound',
      durationMs: STAND_IN_MS,
      soundTracks: kind === 'sound' ? 1 : 0,
    })),
    input.pointed,
    input.at,
  );
  if (!placing.ok) return { ok: false, text: placing.reason };
  return previewPlacing(
    state,
    placing.before,
    placing.after,
    placing.select[0],
    input.pointed,
    input.at,
    kinds.length,
  );
}
