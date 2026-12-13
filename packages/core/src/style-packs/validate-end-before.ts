/**
 * `endBefore` of a text: the text has at most the room from its own left edge to the left edge of
 * another node as drawn, less a gap. A property of format version 3. The property itself is
 * checked per text (`checkEndBefore`); which node it names is checked over the whole frame
 * (`checkEndBeforeLinks`), because it must be a node that stands under a group the text is in, and
 * the texts must not wait for each other in a circle.
 */

import { isPlainObject } from '../field-checks.ts';
import type { ExprScope } from './check-scope.ts';
import type { PackContext } from './pack-context.ts';
import { checkValue } from './properties.ts';
import { FORMAT_VERSION_3 } from './types.ts';

/** The keys of `endBefore`. */
const KEYS = ['node', 'gap'];

/** What one text's `endBefore` says is checked: its shape, the text it is on, the version. */
export function checkEndBefore(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  const at = `${path}.endBefore`;
  if (!context.has(at, FORMAT_VERSION_3)) return;
  const value = node.endBefore;
  if (!isPlainObject(value)) {
    context.report(at, 'must be an object with the id of a node (`node`) and a `gap`');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!KEYS.includes(key)) context.report(`${at}.${key}`, 'is not a property of endBefore');
  }
  if (typeof value.node !== 'string' || value.node === '') {
    context.report(`${at}.node`, 'must be the id of a node');
  }
  if (Object.hasOwn(value, 'gap')) checkValue(context, `${at}.gap`, value.gap, 'number', scope);
  if (typeof node.id !== 'string') {
    context.report(
      `${path}.id`,
      'is required on a text with endBefore: the node it ends before is found by its id',
    );
  }
  if (Object.hasOwn(node, 'wrap') && node.wrap !== false) {
    context.report(
      at,
      'cannot be used when the text wraps: only a text on one line ends before a node',
    );
  }
  if (Object.hasOwn(node, 'align') && node.align !== 'left') {
    context.report(
      at,
      'cannot be used unless the text is aligned left: it is the left edge the room is counted from',
    );
  }
}

/** A node on the way to the texts: its id and what it holds. */
interface Walked {
  readonly ids: Set<string>;
  waiting: Waiting[];
}

/** A text with an `endBefore`, waiting for a group that holds the node it names. */
interface Waiting {
  readonly path: string;
  readonly id: string | null;
  readonly target: string;
}

/**
 * Checks that every `endBefore` names a node under a group the text is in, never the text itself,
 * and that no texts wait for each other in a circle.
 */
export function checkEndBeforeLinks(context: PackContext, root: readonly unknown[]): void {
  const ends = new Map<string, string>();
  const waiting: Waiting[] = [];
  root.forEach((node, index) => {
    waiting.push(...walk(context, node, `root[${index}]`, ends).waiting);
  });
  for (const text of waiting) {
    context.report(
      `${text.path}.endBefore.node`,
      `"${text.target}" is not under a group this text is in: it must be a node next to the text or under one of the groups around it`,
    );
  }
  for (const start of ends.keys()) {
    const seen = new Set<string>();
    for (let at: string | undefined = start; at !== undefined; at = ends.get(at)) {
      if (seen.has(at)) {
        context.report(
          'root',
          `the texts ${[...seen].join(', ')} end before each other in a circle`,
        );
        return;
      }
      seen.add(at);
    }
  }
}

/** Walks `node` and what is under it: its ids, and the texts still looking for their node. */
function walk(
  context: PackContext,
  node: unknown,
  path: string,
  ends: Map<string, string>,
): Walked {
  const found: Walked = { ids: new Set(), waiting: [] };
  if (!isPlainObject(node)) return found;
  const held: unknown[] =
    node.type === 'repeat' ? [node.item] : Array.isArray(node.children) ? node.children : [];
  held.forEach((child, index) => {
    const own = node.type === 'repeat' ? `${path}.item` : `${path}.children[${index}]`;
    const walked = walk(context, child, own, ends);
    for (const id of walked.ids) found.ids.add(id);
    found.waiting.push(...walked.waiting);
  });
  const id = typeof node.id === 'string' ? node.id : null;
  if (node.type === 'text' && isPlainObject(node.endBefore)) {
    const target = node.endBefore.node;
    if (typeof target === 'string') {
      if (target === id) {
        context.report(`${path}.endBefore.node`, 'is the text itself');
      } else {
        found.waiting.push({ path, id, target });
        if (id !== null) ends.set(id, target);
      }
    }
  }
  found.waiting = found.waiting.filter((text) => !found.ids.has(text.target));
  if (id !== null) found.ids.add(id);
  return found;
}
