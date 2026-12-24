/** Checks `outlineEdge`, what a shape that is the edge under a line says of itself. */

import { isPlainObject } from '../field-checks.ts';
import type { ExprScope } from './check-scope.ts';
import type { PackContext } from './pack-context.ts';
import { checkValue } from './properties.ts';
import { FORMAT_VERSION_5 } from './types.ts';

export function checkOutlineEdge(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!context.has(path, FORMAT_VERSION_5)) return;
  if (!isPlainObject(value)) {
    context.report(path, 'must be { ink, auto }');
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== 'ink' && key !== 'auto') {
      context.report(`${path}.${key}`, 'is not a property of an outline edge');
    }
  }
  if (Object.hasOwn(value, 'ink')) checkValue(context, `${path}.ink`, value.ink, 'colour', scope);
  if (Object.hasOwn(value, 'auto')) {
    checkValue(context, `${path}.auto`, value.auto, 'boolean', scope);
  }
}

/** An edge takes no room, which a child of a row or column would be given. */
export function checkNoEdgeInLayout(context: PackContext, child: unknown, path: string): void {
  if (isPlainObject(child) && Object.hasOwn(child, 'outlineEdge')) {
    context.report(
      `${path}.outlineEdge`,
      'cannot be a child of a row or column layout: put it in a group with the shape it is under',
    );
  }
}
