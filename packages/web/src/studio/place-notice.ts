/**
 * What the user is told after a file was put on the time line, when something happened besides
 * the clips arriving: the card that ends the video was lengthened (with Keep card length and
 * Fit), could not be, the clips were cut at the longest video, a sound track had no track to go on,
 * or the clips went to another track than the one they were dropped on. Nothing is said for a
 * plain placing.
 */

import { MAX_VIDEO_MS } from '@ord/core/edit';
import type { PlaceNotes } from '@ord/core/edit';
import type { SceneKind } from '@ord/core';
import type { ToastKind } from '../messages.ts';
import { showToast } from '../ui/toast.ts';
import { formatSeconds } from '../ui/time-format.ts';

const CARD_NAMES: Readonly<Record<SceneKind, string>> = {
  playerCard: 'player card',
  beatmapCard: 'beatmap card',
  results: 'results card',
};

/** What to say of a placing; null when there is nothing to say. */
export function placedMessage(
  name: string,
  notes: PlaceNotes,
  audioTrackLimit: number,
): { text: string; kind: ToastKind } | null {
  const parts: string[] = [];
  let kind: ToastKind = 'info';
  if (notes.cardExtended !== null) {
    const { scene, to } = notes.cardExtended;
    parts.push(`the ${CARD_NAMES[scene]} now lasts until ${formatSeconds(to)}`);
  }
  if (notes.cardKept !== null) {
    parts.push(`the card at the end could not be lengthened: ${notes.cardKept}`);
    kind = 'warning';
  }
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

/** What the notice's buttons do. */
export interface NoticeActions {
  /** Takes the placing back and puts the file again without lengthening the card. */
  keepCardLength(): void;
  /** Zooms the timeline to show the whole video. */
  fit(): void;
}

/** Shows what `placedMessage` says of a placing, with its buttons; nothing when it says nothing. */
export function showPlacedNotice(
  name: string,
  notes: PlaceNotes,
  audioTrackLimit: number,
  actions: NoticeActions,
): void {
  const message = placedMessage(name, notes, audioTrackLimit);
  if (message === null) return;
  showToast(message.text, message.kind, {
    // Long enough to read it and press a button; at the bottom of the page, where the message wraps
    // (the top bar's slot has no room for it).
    durationMs: 8000,
    inPage: true,
    ...(notes.cardExtended === null
      ? {}
      : {
          actions: [
            { label: 'Keep card length', run: () => actions.keepCardLength() },
            { label: 'Fit', run: () => actions.fit() },
          ],
        }),
  });
}
