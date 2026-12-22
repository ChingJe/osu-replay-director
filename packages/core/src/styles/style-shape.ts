import { LOOK_STYLE_VARIANTS } from '../theme/looks.ts';
import { REFERENCE_FRAMES } from './reference-frame.ts';
import type { FrameShape, LayoutRect } from './reference-frame.ts';
import type { StyleDefinition, StyleRegistry } from './registry.ts';

/** The shape of the videos `style` is made for. */
export function shapeOfStyle(style: Pick<StyleDefinition, 'orientation'>): FrameShape {
  return style.orientation ?? 'horizontal';
}

/**
 * Where a style of `from` videos that is placed at `box` is in a video of the shape `to`: at its
 * own size, its centre at the same share of the frame, moved to be inside the frame (in the middle
 * of it, where it is larger). In its own shape it is where it says.
 */
export function boxInShape(
  box: Readonly<LayoutRect>,
  from: FrameShape,
  to: FrameShape,
): LayoutRect {
  if (from === to) return { ...box };
  const [own, frame] = [REFERENCE_FRAMES[from], REFERENCE_FRAMES[to]];
  const place = (start: number, length: number, ownSide: number, side: number): number => {
    if (length >= side) return (side - length) / 2;
    const centre = ((start + length / 2) / ownSide) * side;
    const inside = Math.min(side - length, Math.max(0, centre - length / 2));
    return Math.round(inside * 100) / 100;
  };
  return {
    ...box,
    x: place(box.x, box.width, own.width, frame.width),
    y: place(box.y, box.height, own.height, frame.height),
  };
}

const VERTICAL_SUFFIX = '-vertical';
const VARIANT_SUFFIX = new RegExp(`-(?:${LOOK_STYLE_VARIANTS.join('|')})$`);

/**
 * The vertical style of the group `styleId` is of: the one whose id is its own, or without the
 * name of an optional style (`x:combo.set-track`) the group's, followed by `-vertical`. Null when
 * there is none, or when the style is vertical itself.
 */
export function verticalStyleOf(styles: StyleRegistry, styleId: string): StyleDefinition | null {
  if (styles.get(styleId)?.orientation === 'vertical') return null;
  for (const base of [styleId, styleId.replace(VARIANT_SUFFIX, '')]) {
    const found = styles.get(`${base}${VERTICAL_SUFFIX}`);
    if (found?.orientation === 'vertical') return found;
  }
  return null;
}
