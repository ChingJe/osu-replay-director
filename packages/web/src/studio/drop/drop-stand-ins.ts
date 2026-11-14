/**
 * Placing stand-ins for files that are not placed yet, on a copy of the project: `placeMedia`
 * returns a new time line and changes nothing, so what it says is where the files will go. The
 * marks while files are dragged use it with a fixed length for every file; the places held for
 * files that are importing use it with the lengths the files are known to have.
 */

import { MIN_CLIP_MS, applyEdit } from '@ord/core/edit';
import type { EditTimeline, FileItem, MediaItem, ProjectMediaParams } from '@ord/core/edit';
import type { VideoScene } from '@ord/core';
import { addCustomElement } from '../../project/layout-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What is known of a file that is to be placed. */
export interface FilePlan {
  readonly sound: boolean;
  /** How long it lasts on the timeline, ms. */
  readonly durationMs: number;
  /** How many sound tracks it brings (a sound file brings one). */
  readonly soundTracks: number;
}

/** The hash a stand-in sound file has. */
export const STAND_IN_FILE = '0'.repeat(64);

/** What placing the stand-ins came to. */
export type StandInPlacing =
  | {
      readonly ok: true;
      /** The time line before and after, and what `placeMedia` answered. */
      readonly before: EditTimeline;
      readonly after: EditTimeline;
      readonly select: readonly string[];
      readonly notes: NonNullable<Extract<ReturnType<typeof applyEdit>, { ok: true }>['notes']>;
      /** The element the stand-in pictures show; null when every file is a sound. */
      readonly element: string | null;
    }
  | { readonly ok: false; readonly reason: string };

/** Places stand-ins for `files` from `at` on `pointed` (or where the rules put them); the project stays as it was. */
export function placeStandIns(
  state: StudioState,
  params: ProjectMediaParams,
  scene: VideoScene,
  files: readonly FilePlan[],
  pointed: string | null,
  at: number,
): StandInPlacing {
  if (files.length === 0) return { ok: false, reason: 'Nothing to place' };
  const base = state.committed;
  // A video element is what a picture or video would be; sounds need none.
  let layout = base.layout;
  let element: string | null = null;
  if (files.some((file) => !file.sound)) {
    const added = addCustomElement(base.layout, 'video', scene);
    if (added === null) {
      return { ok: false, reason: 'The layout has no room for another picture or video' };
    }
    layout = added.layout;
    element = added.id;
  }
  const items: FileItem[] = files.map((file) => {
    const duration = Math.max(MIN_CLIP_MS, file.durationMs);
    const sounds = Array.from({ length: file.soundTracks }, (_, stream) => ({ stream }));
    return file.sound
      ? {
          kind: 'sound',
          asset: { sha256: STAND_IN_FILE, type: 'wav', name: 'sound' },
          inPoint: 0,
          duration,
          sounds,
        }
      : { kind: 'element', elementId: element!, inPoint: 0, duration, sounds };
  });
  const item: MediaItem = items.length === 1 ? items[0]! : { kind: 'row', items };
  const result = applyEdit(
    base.timeline,
    layout,
    { op: 'placeMedia', item, at, track: pointed, params },
    state.editContext(),
  );
  if (!result.ok) return { ok: false, reason: result.reason };
  return {
    ok: true,
    before: base.timeline,
    after: result.timeline,
    select: result.select ?? [],
    notes: result.notes!,
    element,
  };
}
