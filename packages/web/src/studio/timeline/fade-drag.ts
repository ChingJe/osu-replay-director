/**
 * The drag of a fade handle on a clip's top corner: the fade's length follows the pointer, in whole
 * frames, within the clip and what the other fade leaves. It is one step of the history when the
 * pointer is released, and nothing when it ends where it began. A fade of a picture or a sound
 * whose link has its fades linked takes its partner with it; Alt at any moment of the drag keeps
 * the partner where it is.
 */

import { clipDuration, clipPlaces } from '@ord/core/edit';
import type { AudioClip, VideoClip } from '@ord/core/edit';
import { fadeLimit } from './audio-model.ts';
import { onFrame } from './axis.ts';
import { afterThreshold } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';

/** The name of a fade side's field. */
export function fadeField(side: 'in' | 'out'): 'fadeInMs' | 'fadeOutMs' {
  return side === 'in' ? 'fadeInMs' : 'fadeOutMs';
}

/** Drags the fade handle `side` of the clip `id`. */
export function fadeDrag(
  host: PointerHost,
  event: PointerEvent,
  id: string,
  side: 'in' | 'out',
): Drag {
  const { state } = host;
  const { timeline } = state.committed;
  const found = clipPlaces(timeline).get(id)?.clip as AudioClip | VideoClip | undefined;
  const length = found === undefined ? 0 : clipDuration(found, timeline.clockRate);
  const start = side === 'in' ? (found?.fadeInMs ?? 0) : (found?.fadeOutMs ?? 0);
  const other = side === 'in' ? (found?.fadeOutMs ?? 0) : (found?.fadeInMs ?? 0);
  const x0 = event.clientX;
  const field = fadeField(side);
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
      state.previewEdit({
        op: 'setClip',
        clip: id,
        patch: { [field]: ms },
        alone: ev.altKey === true,
      });
    },
    () => {
      const changed = state.dragging;
      state.finish(`Fade ${side === 'in' ? 'in' : 'out'}`);
      return changed;
    },
    () => state.cancel(),
  );
}
