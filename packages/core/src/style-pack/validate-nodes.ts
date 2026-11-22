/**
 * Checks the frame of a style pack (`root`): which properties each node type has, their values,
 * the limits on nodes, depth and cost, and `repeat`. Its animations are checked by
 * `validate-animations.ts`; keyframes themselves afterwards (see `validate-keyframes.ts`)
 * because what the events that start them carry decides what `event.…` may read there.
 */

import { isPlainObject } from '../field-checks.ts';
import { LIST_FIELDS, MOVE_LISTS, dict, isThumbnailType } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import type { ExprScope } from './check-scope.ts';
import { LINE_HEIGHTS, STYLE_PACK_LIMITS } from './limits.ts';
import type { PackContext } from './pack-context.ts';
import {
  checkAngle,
  checkFont,
  checkGlow,
  checkImageBlur,
  checkKeyword,
  checkLetterSpacing,
  checkOutline,
  checkOrigin,
  checkPlate,
  checkRadius,
  checkScale,
  checkShadow,
  checkStroke,
  checkTranslate,
  checkValue,
} from './properties.ts';
import type { PropKind } from './properties.ts';
import { checkAnimations, checkEasing } from './validate-animations.ts';
import { NODE_TYPES } from './types.ts';
import type { NodeType } from './types.ts';

/** The properties every node has. */
const COMMON = [
  'type',
  'id',
  'x',
  'y',
  'width',
  'height',
  'origin',
  'rotate',
  'scale',
  'translate',
  'opacity',
  'visible',
  'blend',
  'animations',
  'colour',
  'font',
  'size',
  'weight',
  'italic',
  'letterSpacing',
];

/** The properties that cut a stroked line to a part of its length. */
const TRIM = ['trimStart', 'trimEnd'];

const OWN: Readonly<Record<NodeType, readonly string[]>> = dict({
  group: [
    'children',
    'clip',
    'radius',
    'layout',
    'hug',
    'padding',
    'minWidth',
    'maxWidth',
    'centerX',
    'centerY',
  ],
  rect: ['radius', 'fill', 'stroke', 'shadow'],
  ellipse: ['fill', 'stroke'],
  polygon: [
    'points',
    'each',
    'pointX',
    'pointY',
    'untilX',
    'before',
    'after',
    'close',
    'strokePoints',
    'trimStart',
    'trimEnd',
    'fill',
    'stroke',
  ],
  image: ['src', 'fit', 'tint', 'radius', 'stroke', 'blur'],
  text: [
    'text',
    'wrap',
    'align',
    'valign',
    'uppercase',
    'tabular',
    'shadow',
    'maxWidth',
    'shrink',
    'minShrink',
    'lineHeight',
    'bleed',
    'plate',
    'outline',
    'glow',
    'tint',
  ],
  repeat: ['each', 'count', 'max', 'item', 'key', 'move', 'layout'],
}) as Readonly<Record<NodeType, readonly string[]>>;

/** The properties whose value is one kind of literal or expression. */
const SIMPLE: Readonly<Record<string, PropKind>> = dict<PropKind>({
  x: 'geometry',
  y: 'geometry',
  width: 'geometry',
  height: 'geometry',
  opacity: 'number',
  visible: 'boolean',
  colour: 'fill',
  size: 'number',
  weight: 'number',
  italic: 'boolean',
  fill: 'fill',
  tint: 'colour',
  clip: 'boolean',
  uppercase: 'boolean',
  tabular: 'boolean',
  maxWidth: 'number',
  pointX: 'number',
  pointY: 'number',
});

const NODE_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** The running totals of one frame's budget. */
interface Budget {
  nodes: number;
  /** The images written with a `blur`: each costs a filter pass. */
  blurred: number;
  ids: Set<string>;
}

/** What a node is checked in: the scope of its expressions and how deep it is. */
interface Place {
  scope: ExprScope;
  depth: number;
}

/** Checks `root` and returns how many shapes a frame draws at most. */
export function checkRoot(context: PackContext, root: unknown): number {
  if (!Array.isArray(root) || root.length === 0) {
    context.report('root', 'must be a list of at least one node');
    return 0;
  }
  const budget: Budget = { nodes: 0, blurred: 0, ids: new Set() };
  const place: Place = { scope: context.scope(), depth: 1 };
  let primitives = 0;
  root.forEach((node, index) => {
    primitives += checkNode(context, node, `root[${index}]`, place, budget);
  });
  if (budget.nodes > STYLE_PACK_LIMITS.nodes) {
    context.report('root', `has ${budget.nodes} nodes, more than ${STYLE_PACK_LIMITS.nodes}`);
  }
  if (budget.blurred > STYLE_PACK_LIMITS.blurredImages) {
    context.report(
      'root',
      `has ${budget.blurred} images with a blur, more than ${STYLE_PACK_LIMITS.blurredImages}`,
    );
  }
  if (primitives > STYLE_PACK_LIMITS.primitives) {
    context.report(
      'root',
      `could draw ${primitives} shapes in one frame, more than ${STYLE_PACK_LIMITS.primitives}`,
    );
  }
  return primitives;
}

/** Checks one node and what is under it; returns the shapes it draws at most. */
function checkNode(
  context: PackContext,
  node: unknown,
  path: string,
  place: Place,
  budget: Budget,
): number {
  budget.nodes++;
  if (budget.nodes > STYLE_PACK_LIMITS.nodes + 1) return 0;
  if (place.depth > STYLE_PACK_LIMITS.depth) {
    context.report(path, `is nested deeper than ${STYLE_PACK_LIMITS.depth} levels`);
    return 0;
  }
  if (!isPlainObject(node)) {
    context.report(path, 'must be an object');
    return 0;
  }
  const type = node.type;
  if (typeof type !== 'string' || !(NODE_TYPES as readonly string[]).includes(type)) {
    context.report(`${path}.type`, `must be one of ${NODE_TYPES.join(', ')}`);
    return 0;
  }
  const nodeType = type as NodeType;
  const allowed = new Set([...COMMON, ...OWN[nodeType]]);
  for (const key of Object.keys(node)) {
    if (!allowed.has(key))
      context.report(`${path}.${key}`, `is not a property of a ${nodeType} node`);
  }
  checkId(context, node.id, path, budget);
  checkCommon(context, node, path, place.scope);
  switch (nodeType) {
    case 'group':
      return checkGroup(context, node, path, place, budget);
    case 'repeat':
      return checkRepeat(context, node, path, place, budget);
    case 'rect':
    case 'ellipse':
      checkShape(context, node, path, place.scope);
      return 1;
    case 'polygon':
      checkPolygon(context, node, path, place.scope);
      return 1;
    case 'image':
      checkImage(context, node, path, place.scope);
      if (Object.hasOwn(node, 'blur')) budget.blurred++;
      return 1;
    case 'text':
      checkText(context, node, path, place.scope);
      return 1;
  }
}

function checkId(context: PackContext, id: unknown, path: string, budget: Budget): void {
  if (id === undefined) return;
  if (typeof id !== 'string' || !NODE_ID.test(id)) {
    context.report(
      `${path}.id`,
      'must be lower-case letters, digits and dashes, starting with a letter',
    );
    return;
  }
  if (budget.ids.has(id)) context.report(`${path}.id`, `"${id}" is used by another node`);
  budget.ids.add(id);
}

/** The properties every node has. */
function checkCommon(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  for (const [key, value] of Object.entries(node)) {
    const at = `${path}.${key}`;
    switch (key) {
      case 'origin':
        checkOrigin(context, at, value, scope);
        break;
      case 'rotate':
        checkAngle(context, at, value, scope);
        break;
      case 'scale':
        checkScale(context, at, value, scope);
        break;
      case 'translate':
        checkTranslate(context, at, value, scope);
        break;
      case 'letterSpacing':
        checkLetterSpacing(context, at, value, scope);
        break;
      case 'font':
        checkFont(context, at, value, scope);
        break;
      case 'blend':
        checkKeyword(context, at, key, value);
        break;
      case 'animations':
        if (isThumbnailType(context.elementType)) {
          context.report(at, 'a thumbnail is a still picture: it has no animations');
        } else checkAnimations(context, value, at, scope, canTrim(node));
        break;
      case 'weight':
        checkValue(context, at, value, 'number', scope);
        if (typeof value === 'number' && (value < 100 || value > 900)) {
          context.report(at, `${value} is outside 100–900`);
        }
        break;
      default: {
        const kind = SIMPLE[key];
        // Properties of one node type are checked with that type.
        if (kind !== undefined && COMMON.includes(key)) checkValue(context, at, value, kind, scope);
      }
    }
  }
}

function checkGroup(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  place: Place,
  budget: Budget,
): number {
  if (Object.hasOwn(node, 'clip'))
    checkValue(context, `${path}.clip`, node.clip, 'boolean', place.scope);
  if (Object.hasOwn(node, 'radius'))
    checkRadius(context, `${path}.radius`, node.radius, place.scope);
  if (Object.hasOwn(node, 'layout')) checkLayout(context, node, node.layout, `${path}.layout`);
  for (const key of ['hug', 'centerX', 'centerY'] as const) {
    if (Object.hasOwn(node, key))
      checkValue(context, `${path}.${key}`, node[key], 'boolean', place.scope);
  }
  if (Object.hasOwn(node, 'padding')) checkPadding(context, node, `${path}.padding`, place.scope);
  for (const key of ['minWidth', 'maxWidth'] as const) {
    if (Object.hasOwn(node, key))
      checkWidthLimit(context, node, key, `${path}.${key}`, place.scope);
  }
  const children = node.children;
  if (!Array.isArray(children)) {
    context.report(`${path}.children`, 'must be a list of nodes');
    return 0;
  }
  let primitives = 0;
  children.forEach((child, index) => {
    primitives += checkNode(
      context,
      child,
      `${path}.children[${index}]`,
      { scope: place.scope, depth: place.depth + 1 },
      budget,
    );
  });
  return primitives;
}

/** `padding` of a group that hugs: `[top, right, bottom, left]`, none of them below 0. */
function checkPadding(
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

/** `minWidth` or `maxWidth` of a group that hugs: a width in pixels, not below 0. */
function checkWidthLimit(
  context: PackContext,
  node: Record<string, unknown>,
  key: 'minWidth' | 'maxWidth',
  path: string,
  scope: ExprScope,
): void {
  if (!Object.hasOwn(node, 'hug')) context.report(path, 'is only used with hug');
  checkValue(context, path, node[key], 'number', scope);
  const value = node[key];
  if (typeof value === 'number' && value < 0) context.report(path, `${value} is below 0`);
}

function checkLayout(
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

function checkRepeat(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  place: Place,
  budget: Budget,
): number {
  const hasEach = Object.hasOwn(node, 'each');
  const hasCount = Object.hasOwn(node, 'count');
  if (hasEach === hasCount) context.report(path, 'needs exactly one of each and count');
  const max = node.max;
  if (
    typeof max !== 'number' ||
    !Number.isInteger(max) ||
    max < 1 ||
    max > STYLE_PACK_LIMITS.repeatItems
  ) {
    context.report(
      `${path}.max`,
      `must be a whole number from 1 to ${STYLE_PACK_LIMITS.repeatItems}`,
    );
  }
  let each: { source: string; fields: Readonly<Record<string, ExprType>> } | null = null;
  if (hasEach) each = checkEach(context, node.each, `${path}.each`, place.scope);
  if (hasCount) checkValue(context, `${path}.count`, node.count, 'number', place.scope);
  const moves = checkMoves(context, node, path, each);
  if (Object.hasOwn(node, 'layout')) checkLayout(context, node, node.layout, `${path}.layout`);
  if (!Object.hasOwn(node, 'item')) {
    context.report(`${path}.item`, 'is required');
    return 0;
  }
  const inner: Place = {
    scope: { ...place.scope, repeat: { item: each?.fields ?? null, slot: moves } },
    depth: place.depth + 1,
  };
  const times = typeof max === 'number' && Number.isInteger(max) ? max : 1;
  const blurredBefore = budget.blurred;
  const items = checkNode(context, node.item, `${path}.item`, inner, budget);
  // Every item of the repeat has its own blur filter.
  budget.blurred = blurredBefore + (budget.blurred - blurredBefore) * times;
  return times * items;
}

/**
 * The list `each` gives: the list value its items come from and the fields of those items; null
 * when it is not a list.
 */
function checkEach(
  context: PackContext,
  each: unknown,
  path: string,
  scope: ExprScope,
): { source: string; fields: Readonly<Record<string, ExprType>> } | null {
  if (typeof each !== 'string') {
    context.report(path, 'must be a list value or an expression that gives a list');
    return null;
  }
  const source = context.listExpression(path, each, scope);
  const fields = source === null ? undefined : LIST_FIELDS[source];
  return source === null || fields === undefined ? null : { source, fields };
}

/**
 * Checks `key` and `move` (a repeat whose items change places and glide there): they come
 * together, need a list that has a record of its changes, and what places the items depends on
 * that record alone. Returns whether the items move (`slot` can be read in the item).
 */
function checkMoves(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  each: { source: string; fields: Readonly<Record<string, ExprType>> } | null,
): boolean {
  const hasKey = Object.hasOwn(node, 'key');
  const hasMove = Object.hasOwn(node, 'move');
  if (!hasKey && !hasMove) return false;
  if (hasKey !== hasMove) {
    context.report(path, 'needs key and move together');
    return false;
  }
  if (!Object.hasOwn(node, 'each')) {
    context.report(path, 'moves items only of a list (each)');
    return false;
  }
  checkMove(context, node.move, `${path}.move`);
  if (each === null) return false;
  const fields = MOVE_LISTS[each.source];
  if (fields === undefined) {
    context.report(
      `${path}.each`,
      `"${each.source}" has no record of how it changes, so its items cannot move (${Object.keys(MOVE_LISTS).join(', ')})`,
    );
    return false;
  }
  if (typeof node.each === 'string') {
    context.historyExpression(`${path}.each`, node.each, context.historyScope(each.source));
  }
  if (typeof node.key !== 'string') {
    context.report(`${path}.key`, 'must be an expression that gives text or a number');
    return true;
  }
  const identity = Object.fromEntries(
    Object.entries(each.fields).filter(([field]) => fields.includes(field)),
  );
  const type = context.historyExpression(
    `${path}.key`,
    node.key,
    context.historyScope(each.source, { repeat: { item: identity } }),
  );
  if (type !== null && type !== 'text' && type !== 'number') {
    context.report(`${path}.key`, `is ${type}, where text or a number is wanted`);
  }
  return true;
}

/** `move: { duration, easing }`: how long (real ms) and how an item glides to its new place. */
function checkMove(context: PackContext, move: unknown, path: string): void {
  if (!isPlainObject(move)) {
    context.report(path, 'must be { duration, easing }');
    return;
  }
  for (const key of Object.keys(move)) {
    if (key !== 'duration' && key !== 'easing')
      context.report(`${path}.${key}`, 'is not a move property');
  }
  if (!Object.hasOwn(move, 'duration')) context.report(`${path}.duration`, 'is required');
  else
    checkValue(
      context,
      `${path}.duration`,
      move.duration,
      'number',
      context.scope({ paramsOnly: true }),
    );
  if (Object.hasOwn(move, 'easing')) checkEasing(context, move.easing, `${path}.easing`);
}

function checkShape(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
  line = false,
): void {
  if (Object.hasOwn(node, 'fill')) checkValue(context, `${path}.fill`, node.fill, 'fill', scope);
  if (Object.hasOwn(node, 'radius')) checkRadius(context, `${path}.radius`, node.radius, scope);
  if (Object.hasOwn(node, 'stroke')) {
    checkStroke(context, `${path}.stroke`, node.stroke, scope, line ? 'line' : 'box');
  }
  if (Object.hasOwn(node, 'shadow')) checkShadow(context, `${path}.shadow`, node.shadow, scope);
}

/** The most points a polygon's `before` or `after` adds. */
const EXTRA_POINTS = 8;

/** `before` / `after`: up to `EXTRA_POINTS` [x, y] points that may read `first.*` and `last.*`. */
function checkExtraPoints(
  context: PackContext,
  points: unknown,
  path: string,
  scope: ExprScope,
): void {
  if (!Array.isArray(points) || points.length > EXTRA_POINTS) {
    context.report(path, `must be a list of at most ${EXTRA_POINTS} [x, y] points`);
    return;
  }
  points.forEach((point: unknown, index) => {
    if (!Array.isArray(point) || point.length !== 2) {
      context.report(`${path}[${index}]`, 'must be [x, y]');
      return;
    }
    point.forEach((entry: unknown, axis) => {
      checkValue(context, `${path}[${index}][${axis}]`, entry, 'number', scope);
    });
  });
}

/**
 * `trimStart` and `trimEnd`: how much of the length of an open, stroked line is drawn, 0 to 1
 * (a number written out is held to that range).
 */
/** Whether a node's line can be trimmed: an open polygon with a stroke (see `checkTrim`). */
function canTrim(node: Record<string, unknown>): boolean {
  return node.type === 'polygon' && node.close === 'none' && Object.hasOwn(node, 'stroke');
}

function checkTrim(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  const used = TRIM.filter((name) => Object.hasOwn(node, name));
  if (used.length === 0) return;
  if (node.close !== 'none') {
    context.report(`${path}.${used[0]}`, 'is only used with close: "none"');
  }
  if (!Object.hasOwn(node, 'stroke')) context.report(`${path}.${used[0]}`, 'needs a stroke');
  for (const name of used) {
    const value = node[name];
    checkValue(context, `${path}.${name}`, value, 'number', scope);
    if (typeof value === 'number' && (value < 0 || value > 1)) {
      context.report(`${path}.${name}`, `${value} is outside 0–1`);
    }
  }
}

function checkPolygon(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  checkShape(context, node, path, scope, true);
  checkTrim(context, node, path, scope);
  const hasPoints = Object.hasOwn(node, 'points');
  const hasEach = Object.hasOwn(node, 'each');
  if (hasPoints === hasEach) context.report(path, 'needs exactly one of points and each');
  if (hasPoints) {
    const points = node.points;
    if (!Array.isArray(points) || points.length < 2 || points.length > 64) {
      context.report(`${path}.points`, 'must be a list of 2 to 64 [x, y] points');
    } else {
      points.forEach((point: unknown, index) => {
        if (!Array.isArray(point) || point.length !== 2) {
          context.report(`${path}.points[${index}]`, 'must be [x, y]');
          return;
        }
        point.forEach((entry: unknown, axis) => {
          checkValue(context, `${path}.points[${index}][${axis}]`, entry, 'number', scope);
        });
      });
    }
  }
  if (hasEach) {
    const fields = checkEach(context, node.each, `${path}.each`, scope)?.fields ?? null;
    const inner: ExprScope = { ...scope, repeat: { item: fields } };
    for (const axis of ['pointX', 'pointY'] as const) {
      if (!Object.hasOwn(node, axis)) context.report(`${path}.${axis}`, 'is required with each');
      else checkValue(context, `${path}.${axis}`, node[axis], 'number', inner);
    }
    if (Object.hasOwn(node, 'untilX')) {
      checkValue(context, `${path}.untilX`, node.untilX, 'number', scope);
    }
    const ends: ExprScope = { ...scope, ends: true };
    for (const side of ['before', 'after'] as const) {
      if (Object.hasOwn(node, side)) checkExtraPoints(context, node[side], `${path}.${side}`, ends);
    }
  } else {
    for (const name of ['pointX', 'pointY', 'untilX', 'before', 'after']) {
      if (Object.hasOwn(node, name)) context.report(`${path}.${name}`, 'is only used with each');
    }
  }
  if (Object.hasOwn(node, 'close')) checkKeyword(context, `${path}.close`, 'close', node.close);
  if (Object.hasOwn(node, 'strokePoints')) {
    checkValue(context, `${path}.strokePoints`, node.strokePoints, 'boolean', scope);
    if (!hasEach) context.report(`${path}.strokePoints`, 'is only used with each');
    else if (node.close === 'none' && node.strokePoints !== false) {
      context.report(
        `${path}.strokePoints`,
        'is only used with a closed polygon (not close: "none")',
      );
    }
  }
}

/** The `src` of an image: one of the pack's images, an image parameter, or an image value. */
function checkImage(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  if (Object.hasOwn(node, 'fit')) checkKeyword(context, `${path}.fit`, 'fit', node.fit);
  if (Object.hasOwn(node, 'tint')) checkValue(context, `${path}.tint`, node.tint, 'colour', scope);
  if (Object.hasOwn(node, 'radius')) checkRadius(context, `${path}.radius`, node.radius, scope);
  if (Object.hasOwn(node, 'stroke')) checkStroke(context, `${path}.stroke`, node.stroke, scope);
  if (Object.hasOwn(node, 'blur')) checkImageBlur(context, `${path}.blur`, node.blur, scope);
  checkSource(context, node.src, `${path}.src`, scope);
}

/** What looks like an address or a file path rather than a name. */
const LOOKS_LIKE_ADDRESS = /(?:^[a-z][a-z0-9+.-]*:)|[/\\]|\.(?:png|jpe?g|webp|gif|svg|bmp)$/i;

function checkSource(context: PackContext, src: unknown, path: string, scope: ExprScope): void {
  if (typeof src !== 'string') {
    context.report(path, 'must be an image of the pack, an image parameter or an image value');
    return;
  }
  if (context.assetIds.has(src)) {
    context.usedAssets.add(src);
    return;
  }
  if (LOOKS_LIKE_ADDRESS.test(src)) {
    context.report(path, 'only images inside the pack: no URLs or paths');
    return;
  }
  const type = context.expression(path, src, scope);
  if (type !== null && type !== 'image' && type !== 'null') {
    context.report(
      path,
      `is ${type}, where an image is wanted (an image of the pack, an image parameter or an image value)`,
    );
  }
}

function checkText(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  // A text that wraps may be longer, for it fills several lines.
  const wraps = Object.hasOwn(node, 'wrap') && node.wrap !== false;
  if (typeof node.text !== 'string') context.report(`${path}.text`, 'must be a text template');
  else {
    const most = wraps ? STYLE_PACK_LIMITS.wrappedTextChars : STYLE_PACK_LIMITS.textChars;
    context.template(`${path}.text`, node.text, scope, most);
  }
  if (Object.hasOwn(node, 'wrap')) checkValue(context, `${path}.wrap`, node.wrap, 'boolean', scope);
  if (wraps) checkWrapBox(context, node, path);
  for (const key of ['align', 'valign'] as const) {
    if (Object.hasOwn(node, key)) checkKeyword(context, `${path}.${key}`, key, node[key]);
  }
  for (const key of ['uppercase', 'tabular'] as const) {
    if (Object.hasOwn(node, key))
      checkValue(context, `${path}.${key}`, node[key], 'boolean', scope);
  }
  if (Object.hasOwn(node, 'maxWidth'))
    checkValue(context, `${path}.maxWidth`, node.maxWidth, 'number', scope);
  if (Object.hasOwn(node, 'shrink')) checkKeyword(context, `${path}.shrink`, 'shrink', node.shrink);
  if (Object.hasOwn(node, 'minShrink')) {
    checkValue(context, `${path}.minShrink`, node.minShrink, 'number', scope);
    const least = node.minShrink;
    if (typeof least === 'number' && (least < 0 || least > 1)) {
      context.report(`${path}.minShrink`, `${least} is outside 0–1`);
    }
  }
  if (Object.hasOwn(node, 'bleed')) {
    checkValue(context, `${path}.bleed`, node.bleed, 'number', scope);
    const room = node.bleed;
    if (typeof room === 'number' && (room < 0 || room > STYLE_PACK_LIMITS.textBleed)) {
      context.report(`${path}.bleed`, `${room} is outside 0–${STYLE_PACK_LIMITS.textBleed}`);
    }
  }
  if (Object.hasOwn(node, 'lineHeight')) {
    checkValue(context, `${path}.lineHeight`, node.lineHeight, 'number', scope);
    const spacing = node.lineHeight;
    if (typeof spacing === 'number' && (spacing < LINE_HEIGHTS.min || spacing > LINE_HEIGHTS.max)) {
      context.report(
        `${path}.lineHeight`,
        `${spacing} is outside ${LINE_HEIGHTS.min}–${LINE_HEIGHTS.max}`,
      );
    }
  }
  if (Object.hasOwn(node, 'tint')) checkValue(context, `${path}.tint`, node.tint, 'colour', scope);
  if (Object.hasOwn(node, 'shadow')) checkShadow(context, `${path}.shadow`, node.shadow, scope);
  if (Object.hasOwn(node, 'plate')) checkPlate(context, `${path}.plate`, node.plate, scope);
  if (Object.hasOwn(node, 'outline')) checkOutline(context, `${path}.outline`, node.outline, scope);
  if (Object.hasOwn(node, 'glow')) checkGlow(context, `${path}.glow`, node.glow, scope);
}

/**
 * A text that wraps breaks at its width: it must have one. It is not shrunk to a `maxWidth`
 * either, unless it shrinks in both directions (`shrink: "both"`): it is then shrunk by the
 * width it would have on one line and breaks at what the shrunk text has room for.
 */
function checkWrapBox(context: PackContext, node: Record<string, unknown>, path: string): void {
  if (!Object.hasOwn(node, 'width')) context.report(`${path}.width`, 'is required when wrap is on');
  else if (typeof node.width === 'number' && node.width <= 0) {
    context.report(`${path}.width`, 'must be larger than 0 when wrap is on');
  }
  if (Object.hasOwn(node, 'maxWidth') && (node.shrink === undefined || node.shrink === 'x')) {
    context.report(
      `${path}.maxWidth`,
      'cannot be used with wrap unless shrink is both: a wrapped text breaks at its width',
    );
  }
}
