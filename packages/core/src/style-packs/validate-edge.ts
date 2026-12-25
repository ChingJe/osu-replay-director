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

/** An edge, or a `repeat` of edges: the id is on the `repeat`, the `outlineEdge` on its item. */
function isEdgeNode(node: unknown): boolean {
  if (!isPlainObject(node)) return false;
  return Object.hasOwn(node, 'outlineEdge') || (node.type === 'repeat' && isEdgeNode(node.item));
}

/**
 * No text ends before an edge: the edge takes no room, and whether it is there follows the width of
 * Text outline, which would squeeze the text.
 */
export function checkNoTextEndsAtEdge(context: PackContext, root: readonly unknown[]): void {
  const edges = new Set<string>();
  const ends: { readonly path: string; readonly target: string }[] = [];
  const walk = (node: unknown, path: string): void => {
    if (!isPlainObject(node)) return;
    if (typeof node.id === 'string' && isEdgeNode(node)) edges.add(node.id);
    const target = isPlainObject(node.endBefore) ? node.endBefore.node : undefined;
    if (node.type === 'text' && typeof target === 'string') ends.push({ path, target });
    if (node.type === 'repeat') walk(node.item, `${path}.item`);
    else if (Array.isArray(node.children)) {
      for (const [index, child] of node.children.entries()) {
        walk(child, `${path}.children[${index}]`);
      }
    }
  };
  for (const [index, node] of root.entries()) walk(node, `root[${index}]`);
  for (const { path, target } of ends) {
    if (!edges.has(target)) continue;
    context.report(
      `${path}.endBefore.node`,
      `"${target}" is an outline edge, which takes no room: name what it is under`,
    );
  }
}
