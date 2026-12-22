/**
 * A small static preview for the layout picker: each element track's box in a miniature frame. It is
 * a drawing of the idea, not a render.
 */

import { REFERENCE_FRAMES } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import type { LayoutPresetTracks } from '@ord/core/edit';
import { el } from '../../dom.ts';

const FRAME = REFERENCE_FRAMES.horizontal;

/**
 * Where the skin's elements, which place themselves, roughly are in the reference frame (by the
 * id of their track in the built-in layout presets): only for the layout thumbnails.
 */
const SKIN_PLACES: Readonly<Record<string, LayoutRect>> = {
  'skin-score': { x: 1580, y: 0, width: 340, height: 64 },
  'skin-accuracy': { x: 1760, y: 66, width: 160, height: 34 },
  'skin-progress': { x: 1700, y: 68, width: 30, height: 30 },
  'skin-health': { x: 0, y: 0, width: 880, height: 40 },
  'skin-combo': { x: 0, y: 1000, width: 260, height: 80 },
  'skin-keys': { x: 1850, y: 400, width: 70, height: 300 },
  skip: { x: 1690, y: 970, width: 230, height: 110 },
};

const PLAYFIELD: LayoutRect = { x: 384, y: 126, width: 1152, height: 864 };

/** One box of the miniature at `rect`, turned by `rotation` degrees. */
function miniBox(rect: Readonly<LayoutRect>, rotation: number, playfield: boolean): HTMLElement {
  const box = el('i', { class: playfield ? 'studio-mini__playfield' : 'studio-mini__element' });
  box.style.left = `${(rect.x / FRAME.width) * 100}%`;
  box.style.top = `${(rect.y / FRAME.height) * 100}%`;
  box.style.width = `${(rect.width / FRAME.width) * 100}%`;
  box.style.height = `${(rect.height / FRAME.height) * 100}%`;
  if (rotation !== 0) box.style.transform = `rotate(${rotation}deg)`;
  return box;
}

/** A miniature of the gameplay of `tracks`: the playfield's box and the box of each element track. */
export function layoutThumb(tracks: Readonly<LayoutPresetTracks> | undefined): HTMLElement {
  const frame = el('div', { class: 'studio-mini', attrs: { 'aria-hidden': 'true' } });
  if (tracks === undefined) return frame;
  const playfield = tracks.video.find((entry) => 'role' in entry && entry.role === 'playfield');
  frame.append(
    miniBox(
      playfield !== undefined && 'transform' in playfield && playfield.transform?.rect != null
        ? playfield.transform.rect
        : PLAYFIELD,
      0,
      true,
    ),
  );
  for (const track of tracks.video) {
    if (!('clips' in track)) continue;
    const clip = track.clips[0];
    if (clip === undefined) continue;
    const rect = clip.transform.rect ?? SKIN_PLACES[track.id];
    if (rect === undefined) continue;
    frame.append(miniBox(rect, clip.transform.rotation.value, false));
  }
  return frame;
}
