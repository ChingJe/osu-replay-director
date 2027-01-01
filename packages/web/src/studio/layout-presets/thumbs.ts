/**
 * A small static preview for the layout picker: each element track's box in a miniature frame. It is
 * a drawing of the idea, not a render.
 */

import { REFERENCE_FRAMES, boxInShape } from '@ord/core';
import type { FrameShape, LayoutRect } from '@ord/core';
import type { LayoutPresetTracks } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { computeLayout, playfieldBox } from '../../render/layout.ts';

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

function playfieldIn(shape: FrameShape): LayoutRect {
  const { width, height } = REFERENCE_FRAMES[shape];
  return playfieldBox(computeLayout(width, height));
}

/** One box of the miniature of a frame of `shape` at `rect`, turned by `rotation` degrees. */
function miniBox(
  rect: Readonly<LayoutRect>,
  shape: FrameShape,
  rotation: number,
  playfield: boolean,
): HTMLElement {
  const frame = REFERENCE_FRAMES[shape];
  const box = el('i', { class: playfield ? 'studio-mini__playfield' : 'studio-mini__element' });
  box.style.left = `${(rect.x / frame.width) * 100}%`;
  box.style.top = `${(rect.y / frame.height) * 100}%`;
  box.style.width = `${(rect.width / frame.width) * 100}%`;
  box.style.height = `${(rect.height / frame.height) * 100}%`;
  if (rotation !== 0) box.style.transform = `rotate(${rotation}deg)`;
  return box;
}

/** A miniature of the gameplay of `tracks`, for videos of `shape`: the box of each playfield and of each element track. */
export function layoutThumb(
  tracks: Readonly<LayoutPresetTracks> | undefined,
  shape: FrameShape,
): HTMLElement {
  const vertical = shape === 'vertical' ? ' studio-mini--vertical' : '';
  const frame = el('div', { class: `studio-mini${vertical}`, attrs: { 'aria-hidden': 'true' } });
  if (tracks === undefined) return frame;
  const playfields = tracks.video.flatMap((entry) =>
    'role' in entry && entry.role === 'playfield' ? [entry.transform?.rect] : [],
  );
  for (const rect of playfields.length === 0 ? [null] : playfields) {
    frame.append(miniBox(rect ?? playfieldIn(shape), shape, 0, true));
  }
  for (const track of tracks.video) {
    if (!('clips' in track)) continue;
    const clip = track.clips[0];
    if (clip === undefined) continue;
    const place = SKIN_PLACES[track.id];
    const rect =
      clip.transform.rect ??
      (place === undefined || shape === 'horizontal'
        ? place
        : boxInShape(place, 'horizontal', shape));
    if (rect === undefined) continue;
    const box = miniBox(rect, shape, clip.transform.rotation.value, false);
    // In most looks its box lies over both playfields, which it would hide.
    if (clip.type === 'comparison') frame.prepend(box);
    else frame.append(box);
  }
  return frame;
}
