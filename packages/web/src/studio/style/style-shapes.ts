import { shapeOfStyle } from '@ord/core';
import type { FrameShape, StyleDefinition, StyledType } from '@ord/core';

export interface StyleShapeGroup {
  /** Null: the only group, of styles made for the project's shape, which needs no heading. */
  readonly title: 'Vertical' | 'Horizontal' | null;
  readonly styles: readonly StyleDefinition[];
}

const TITLES = { vertical: 'Vertical', horizontal: 'Horizontal' } as const;

/** A thumbnail has one shape in every project, so its styles are one group. */
export function styleShapeGroups(
  styles: readonly StyleDefinition[],
  type: StyledType,
  shape: FrameShape,
): StyleShapeGroup[] {
  const ours = styles.filter((style) => shapeOfStyle(style) === shape);
  if (type === 'thumbnail' || ours.length === styles.length) return [{ title: null, styles }];
  const other = shape === 'vertical' ? 'horizontal' : 'vertical';
  const others = styles.filter((style) => shapeOfStyle(style) === other);
  return [
    { title: TITLES[shape], styles: ours },
    { title: TITLES[other], styles: others },
  ].filter((group) => group.styles.length > 0);
}
