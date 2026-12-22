/**
 * What the user is told after a file was put on the time line, when something happened besides
 * the clips arriving: the video got longer (with Fit), the clips were cut at the longest video, a
 * sound track had no track to go on, or the clips went to another track than the one they were
 * dropped on. Nothing is said for a plain placing.
 */

import { MAX_VIDEO_MS } from '@ord/core/edit';
import type { PlaceNotes } from '@ord/core/edit';
import type { ToastKind } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';
import { OTHER_VERSION } from './place-file.ts';
import { formatSeconds } from '../../ui/time-format.ts';

/** What to say of a placing; null when there is nothing to say. */
export function placedMessage(
  name: string,
  notes: PlaceNotes,
  audioTrackLimit: number,
  longerTo: number | null,
  how: readonly string[] = [],
): { text: string; kind: ToastKind } | null {
  const parts: string[] = [...how];
  let kind: ToastKind = 'info';
  if (longerTo !== null) parts.push(`the video is now ${formatSeconds(longerTo)} long`);
  if (notes.trimmedAtMax) {
    parts.push(`cut at the longest video, ${MAX_VIDEO_MS / 3_600_000} hours`);
  }
  if (notes.skippedSounds.length > 0) {
    const tracks = notes.skippedSounds.map((track) => track + 1).join(', ');
    parts.push(
      `sound track ${tracks} was not added: a project has at most ${audioTrackLimit} audio tracks${notes.soundClips === 0 ? ', so the video is muted' : ''}`,
    );
    kind = 'warning';
  }
  if (notes.pointedBusy) {
    parts.push(`the track it was dropped on was not free, so it went on ${notes.where[0]}`);
  }
  return parts.length === 0 ? null : { text: `Placed ‘${name}’ · ${parts.join(' · ')}`, kind };
}

/** Tells that the files `names` arrived for a version that is not the open one any more. */
export function showNotPlacedNotice(names: readonly string[]): void {
  const text =
    names.length === 1
      ? `${names[0]!} was added to the library. ${OTHER_VERSION}`
      : `${names.length} files were added to the library. They were not placed: another version was opened.`;
  showToast(text, 'warning', { durationMs: 8000, inPage: true });
}

/** Shows what `placedMessage` says of a placing, with Fit when the video got longer; nothing when it says nothing. */
export function showPlacedNotice(
  name: string,
  notes: PlaceNotes,
  audioTrackLimit: number,
  longerTo: number | null,
  fit: () => void,
  /** For files dropped from the desktop: how they were brought in ("linked"), and the Undo that takes the placing back. */
  dropped?: { how: readonly string[]; undo(): void; copy?: () => void },
): void {
  const message = placedMessage(name, notes, audioTrackLimit, longerTo, dropped?.how);
  if (message === null) return;
  const actions = [
    ...(dropped === undefined ? [] : [{ label: 'Undo', run: dropped.undo }]),
    // Only for files that were linked: the clips stay, the library keeps a copy.
    ...(dropped?.copy === undefined ? [] : [{ label: 'Copy into library', run: dropped.copy }]),
    ...(longerTo === null ? [] : [{ label: 'Fit', run: fit }]),
  ];
  showToast(message.text, message.kind, {
    // Long enough to read it and press a button; at the bottom of the page, where the message wraps
    // (the top bar's slot has no room for it).
    durationMs: 8000,
    inPage: true,
    ...(actions.length === 0 ? {} : { actions }),
  });
}
