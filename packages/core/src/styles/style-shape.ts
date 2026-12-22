import { LOOK_STYLE_VARIANTS } from '../theme/looks.ts';
import { REFERENCE_FRAMES } from './reference-frame.ts';
import type { FrameShape, LayoutRect } from './reference-frame.ts';
import type { StyleDefinition, StyleRegistry } from './registry.ts';

export function shapeOfStyle(style: Pick<StyleDefinition, 'orientation'>): FrameShape {
  return style.orientation ?? 'horizontal';
}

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
 * Its id is that of the style, or of the group an optional style (`x:combo.set-track`) is of,
 * followed by `-vertical`.
 */
export function verticalStyleOf(styles: StyleRegistry, styleId: string): StyleDefinition | null {
  if (styles.get(styleId)?.orientation === 'vertical') return null;
  for (const base of [styleId, styleId.replace(VARIANT_SUFFIX, '')]) {
    const found = styles.get(`${base}${VERTICAL_SUFFIX}`);
    if (found?.orientation === 'vertical') return found;
  }
  return null;
}
