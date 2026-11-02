/**
 * The drags of an audio clip's strip: the handle of a fade (its length follows the pointer, within
 * the clip and what the other fade leaves), and a point of the volume line (its time follows the
 * pointer along the clip, its level the pointer's height). Each is one step of the history when
 * the pointer is released, and nothing when it ends where it began.
 */

import { clipDuration, clipPlaces } from '@ord/core/edit';
import type { AudioClip, TimelineEdit } from '@ord/core/edit';
import { onFrame } from './axis.ts';
import { fadeLimit, pointLevelAt, pointTimeAt } from './audio-model.ts';
import { SnapCache, afterThreshold, snapAt } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';

/** Drags the fade handle `side` of the clip `id`. */
export function fadeDrag(
  host: PointerHost,
  event: PointerEvent,
  id: string,
  side: 'in' | 'out',
): Drag {
  const { state } = host;
  const { timeline } = state.committed;
  const found = clipPlaces(timeline).get(id)?.clip as AudioClip | undefined;
  const length = found === undefined ? 0 : clipDuration(found, timeline.clockRate);
  const start = side === 'in' ? (found?.fadeInMs ?? 0) : (found?.fadeOutMs ?? 0);
  const other = side === 'in' ? (found?.fadeOutMs ?? 0) : (found?.fadeInMs ?? 0);
  const x0 = event.clientX;
  const field = side === 'in' ? 'fadeInMs' : 'fadeOutMs';
  return afterThreshold(
    event,
    () => (ev) => {
      const moved = (ev.clientX - x0) / host.pxPerMs();
      const raw = side === 'in' ? start + moved : start - moved;
      const ms = Math.min(
        fadeLimit(length, other, host.frameMs()),
        Math.max(0, onFrame(raw, host.frameMs())),
      );
      if (Math.abs(ms - start) < 1e-6) {
        state.cancel();
        state.say(null);
        return;
      }
      state.previewEdit({ op: 'setClip', clip: id, patch: { [field]: ms }, alone: false });
    },
    () => {
      const changed = state.dragging;
      state.finish(`Fade ${side}`);
      return changed;
    },
    () => state.cancel(),
  );
}

/** The strip a point is dragged in: the page's top and height of the clip's volume line drawing. */
export interface Strip {
  readonly top: number;
  readonly height: number;
}

/** Drags the point `point` of the clip `id`'s volume line; `strip` is where the line is drawn. */
export function pointDrag(
  host: PointerHost,
  event: PointerEvent,
  id: string,
  point: string,
  strip: Strip,
): Drag {
  const { state } = host;
  const { timeline } = state.committed;
  const clip = clipPlaces(timeline).get(id)?.clip as AudioClip | undefined;
  const was = clip?.volume.find((entry) => entry.id === point);
  const cache = new SnapCache();
  return afterThreshold(
    event,
    () => (ev) => {
      if (clip === undefined || was === undefined) return;
      const rate = timeline.clockRate;
      const time = snapAt(host, ev.clientX, ev.shiftKey, undefined, cache);
      // Along the clip: a point dragged past its ends stays at the edge.
      const rel = Math.min(clipDuration(clip, rate), Math.max(0, time - clip.start));
      const at = pointTimeAt(clip, rel, rate);
      const db = pointLevelAt((ev.clientY - strip.top) / strip.height, clip.gainDb);
      if (Math.abs(at - was.at) < 1e-6 && db === was.db) {
        state.cancel();
        state.say(null);
        return;
      }
      const edit: TimelineEdit = {
        op: 'volumePoint',
        clip: id,
        action: { kind: 'move', point, at, db },
      };
      state.previewEdit(edit);
    },
    () => {
      host.guide(null);
      const changed = state.dragging;
      state.finish('Move volume point');
      return changed;
    },
    () => {
      host.guide(null);
      state.cancel();
    },
  );
}
