import { boxInShape } from '@ord/core';
import type { FrameShape, LayoutRect } from '@ord/core';
import { drawnBoxes, shapeOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { styleDefaultBox } from '../render/hud/hud-styles.ts';

/** Roughly, in a horizontal frame: how large they are depends on the images of the skin. */
const SKIN_PLACES: Readonly<Record<string, LayoutRect>> = {
  'skin-score': { x: 1580, y: 0, width: 340, height: 64 },
  'skin-accuracy': { x: 1760, y: 66, width: 160, height: 34 },
  'skin-progress': { x: 1700, y: 68, width: 30, height: 30 },
  'skin-health': { x: 0, y: 0, width: 880, height: 40 },
  'skin-combo': { x: 0, y: 1000, width: 260, height: 80 },
  'skin-keys': { x: 1850, y: 400, width: 70, height: 300 },
  skip: { x: 1690, y: 970, width: 230, height: 110 },
};

/** Where the skin's element on the track `trackId` of a built-in layout preset is, which places itself. */
export function skinPlaceIn(trackId: string, shape: FrameShape): LayoutRect | undefined {
  const place = SKIN_PLACES[trackId];
  return place === undefined || shape === 'horizontal'
    ? place
    : boxInShape(place, 'horizontal', shape);
}

/** `drawnBoxes`, and for an element that was not drawn yet the place its style has by default. */
export function boxesBeforeDrawing(
  rects: ReadonlyMap<string, LayoutRect>,
  timeline: Readonly<Pick<EditTimeline, 'shape'>>,
): ReturnType<typeof drawnBoxes> {
  const drawn = drawnBoxes(rects);
  const shape = shapeOf(timeline);
  return {
    ...drawn,
    element: (clip) =>
      drawn.element(clip) ??
      styleDefaultBox(clip, shape) ??
      skinPlaceIn(clip.type === 'skip' ? 'skip' : `skin-${clip.type}`, shape),
  };
}
