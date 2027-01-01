/** The checks of how a group lays out its children and fits itself to them. */

import { isPlainObject } from '../field-checks.ts';
import type { ExprScope } from './check-scope.ts';
import type { PackContext } from './pack-context.ts';
import { SHARE_PROPERTIES, checkValue, isShare } from './properties.ts';
import { FORMAT_VERSION_6 } from './types.ts';

/** `padding` of a group that hugs: `[top, right, bottom, left]`, none of them below 0. */
export function checkPadding(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  if (!Object.hasOwn(node, 'hug')) context.report(path, 'is only used with hug');
  const padding = node.padding;
  if (!Array.isArray(padding) || padding.length !== 4) {
    context.report(path, 'must be [top, right, bottom, left]');
    return;
  }
  padding.forEach((side: unknown, index) => {
    checkValue(context, `${path}[${index}]`, side, 'number', scope);
    if (typeof side === 'number' && side < 0) {
      context.report(`${path}[${index}]`, `${side} is below 0`);
    }
  });
}

/** `minWidth`, `maxWidth` or `fitWidth` of a group that hugs: a width in pixels, not below 0. */
export function checkWidthLimit(
  context: PackContext,
  node: Record<string, unknown>,
  key: 'minWidth' | 'maxWidth' | 'fitWidth',
  path: string,
  scope: ExprScope,
): void {
  if (!Object.hasOwn(node, 'hug')) context.report(path, 'is only used with hug');
  checkValue(context, path, node[key], 'number', scope);
  const value = node[key];
  if (typeof value === 'number' && value < 0) context.report(path, `${value} is below 0`);
  // A width to fit that is nothing leaves nothing to draw.
  else if (key === 'fitWidth' && value === 0) context.report(path, 'must be above 0');
}

export function checkLayout(
  context: PackContext,
  node: Record<string, unknown>,
  layout: unknown,
  path: string,
): void {
  if (!isPlainObject(layout)) {
    context.report(path, 'must be { direction, gap, align }');
    return;
  }
  for (const key of Object.keys(layout)) {
    if (key !== 'direction' && key !== 'gap' && key !== 'align')
      context.report(`${path}.${key}`, 'is not a layout property');
  }
  const mainSize = layout.direction === 'column' ? 'height' : 'width';
  if (layout.direction !== 'row' && layout.direction !== 'column') {
    context.report(`${path}.direction`, 'must be row or column');
  }
  if (
    Object.hasOwn(layout, 'gap') &&
    (typeof layout.gap !== 'number' || !Number.isFinite(layout.gap))
  ) {
    context.report(`${path}.gap`, 'must be a number');
  }
  if (Object.hasOwn(layout, 'align')) {
    if (layout.align !== 'start' && layout.align !== 'center' && layout.align !== 'end') {
      context.report(`${path}.align`, 'must be start, center or end');
    } else if (layout.align !== 'start' && !Object.hasOwn(node, mainSize)) {
      context.report(
        path,
        `align ${layout.align} needs the ${node.type === 'repeat' ? 'repeat' : 'group'}'s ${mainSize}`,
      );
    }
  }
}

/** Whether `group` is a row that is fitted to a width, which may leave a child out. */
export function fittingRow(group: Record<string, unknown>): boolean {
  const { layout } = group;
  return (
    Object.hasOwn(group, 'hug') &&
    Object.hasOwn(group, 'fitWidth') &&
    isPlainObject(layout) &&
    layout.direction === 'row'
  );
}

/** `optional`: a child such a row leaves out, in a pack of version 6 or later. */
export function checkOptional(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  place: { readonly scope: ExprScope; readonly optional?: boolean },
): void {
  const at = `${path}.optional`;
  if (!context.has(at, FORMAT_VERSION_6)) return;
  if (place.optional !== true) {
    context.report(at, 'is only used on a child of a row of a group with hug and fitWidth');
  } else if (SHARE_PROPERTIES.some((name) => isShare(node[name]))) {
    context.report(
      at,
      'is not used on a child with a share of the group’s box in its place or size',
    );
  }
  checkValue(context, at, node.optional, 'boolean', place.scope);
}
