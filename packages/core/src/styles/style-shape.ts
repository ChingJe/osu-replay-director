import { LOOK_IDS, LOOK_STYLE_VARIANTS } from '../theme/looks.ts';
import { THUMBNAIL_TYPE } from './element-types.ts';
import type { StyledType } from './element-types.ts';
import { REFERENCE_FRAMES } from './reference-frame.ts';
import type { FrameShape, LayoutRect } from './reference-frame.ts';
import type { StyleDefinition, StyleRegistry } from './registry.ts';
import { isUnlisted } from './unlisted.ts';
import { styleDrawsSkin } from './skin-reads.ts';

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

/** Every look of the application draws the kind for vertical videos too. */
function everyLookHasVertical(styles: StyleRegistry, type: StyledType): boolean {
  return LOOK_IDS.every(
    (look) => styles.get(`builtin:${type}.${look}${VERTICAL_SUFFIX}`)?.orientation === 'vertical',
  );
}

/** Whether a project of `shape` lists `style`: one that suits the shape and is offered at all. */
export function isOfferedInShape(
  styles: StyleRegistry,
  style: Readonly<StyleDefinition>,
  shape: FrameShape,
): boolean {
  return !isUnlisted(style.id) && suitsShape(styles, style, shape);
}

/**
 * A horizontal style suits a vertical project only where there is no vertical drawing to take
 * instead: none of its own set, and none of every look for its kind.
 */
function suitsShape(
  styles: StyleRegistry,
  style: Readonly<StyleDefinition>,
  shape: FrameShape,
): boolean {
  if (style.type === THUMBNAIL_TYPE || styleDrawsSkin(style)) return true;
  if (shapeOfStyle(style) === 'vertical') return shape === 'vertical';
  if (shape === 'horizontal') return true;
  return verticalStyleOf(styles, style.id) === null && !everyLookHasVertical(styles, style.type);
}

/** The style a new clip of `type` takes in a project of `shape`: the type's default, or one that stands for it. */
export function defaultStyleInShape(
  styles: StyleRegistry,
  type: StyledType,
  shape: FrameShape,
): StyleDefinition | null {
  const usual = styles.defaultOf(type);
  if (usual === null || suitsShape(styles, usual, shape)) return usual;
  const own = styles.stylesOf(type).find((style) => shapeOfStyle(style) === shape);
  return verticalStyleOf(styles, usual.id) ?? own ?? usual;
}
