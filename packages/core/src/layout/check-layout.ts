/**
 * The strict check of a stored layout (`VideoLayout`), in the style of the export job's: exactly
 * the fields listed, each of the right kind and in range, or the first wrong field's path.
 *
 * Two strengths, by where the layout comes from:
 * - **resolved** (an export job, made by this version): every style is one the registry has, of
 *   the element's type, and every option value is one of the style's, valid.
 * - **stored** (a style profile, possibly made by another version): a style id need only be of
 *   the id form and name the element's type, and option values only be plain values; applying
 *   the layout resolves them (`resolveLayout`), with warnings.
 */

import { boolean, fail, list, number, object, oneOf, pattern, text } from '../field-checks.ts';
import { ELEMENT_TYPES, ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { ElementType } from '../styles/element-types.ts';
import { checkOptionShape, checkOptionValues } from '../styles/option-schema.ts';
import { STYLE_ID, styleIdType } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import {
  ELEMENT_ID,
  LAYOUT_RECT_LIMITS,
  MAX_ADDED_ELEMENTS,
  MAX_ELEMENT_NAME,
  MAX_LAYOUT_ELEMENTS,
} from './layout.ts';
import { ANCHORS } from './resolution.ts';

/** Throws `Invalid` at the first field of `value` that is not a valid rectangle. */
export function checkLayoutRect(value: unknown, path: string): void {
  const fields = object(value, path, ['x', 'y', 'width', 'height']);
  const { position, size } = LAYOUT_RECT_LIMITS;
  number(fields.x, `${path}.x`, position.min, position.max);
  number(fields.y, `${path}.y`, position.min, position.max);
  number(fields.width, `${path}.width`, size.min, size.max);
  number(fields.height, `${path}.height`, size.min, size.max);
}

function checkElement(
  value: unknown,
  path: string,
  registry: StyleRegistry | null,
): { id: string; type: ElementType } {
  const fields = object(value, path, [
    'id',
    'type',
    'styleId',
    'options',
    'rect',
    'anchor',
    'rotation',
    'opacity',
    'locked',
    'name',
    'visible',
    'scenes',
  ]);
  const id = pattern(fields.id, `${path}.id`, ELEMENT_ID, 'an element id');
  const type = oneOf(fields.type, `${path}.type`, ELEMENT_TYPES);
  const styleId = pattern(fields.styleId, `${path}.styleId`, STYLE_ID, 'a style id');
  if (styleIdType(styleId) !== type) fail(`${path}.styleId`, `a style of ${type}`);
  if (registry === null) {
    checkOptionShape(fields.options, `${path}.options`);
  } else {
    const style = registry.get(styleId);
    if (style === undefined) fail(`${path}.styleId`, 'a style this version has');
    checkOptionValues(style.options, fields.options, `${path}.options`);
  }
  if (fields.rect !== null) checkLayoutRect(fields.rect, `${path}.rect`);
  oneOf(fields.anchor, `${path}.anchor`, ANCHORS);
  number(fields.rotation, `${path}.rotation`, -180, 180);
  number(fields.opacity, `${path}.opacity`, 0, 1);
  boolean(fields.locked, `${path}.locked`);
  if (fields.name !== null) text(fields.name, `${path}.name`, MAX_ELEMENT_NAME);
  boolean(fields.visible, `${path}.visible`);
  const allowed = ELEMENT_TYPE_INFO[type].scenes;
  const scenes = list(fields.scenes, `${path}.scenes`, allowed.length);
  if (scenes.length === 0) fail(`${path}.scenes`, 'at least one scene');
  for (const [index, scene] of scenes.entries()) oneOf(scene, `${path}.scenes[${index}]`, allowed);
  if (new Set(scenes).size !== scenes.length) fail(`${path}.scenes`, 'different scenes');
  if (type === 'playfield' && fields.visible !== true) fail(`${path}.visible`, 'true');
  return { id, type };
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid {@link VideoLayout}: at most
 * `MAX_LAYOUT_ELEMENTS` elements of different ids (at most `MAX_ADDED_ELEMENTS` of them of the
 * kinds the user adds), exactly one of them the playfield (which cannot be hidden), each checked
 * as resolved when `registry` is given, else as stored.
 */
export function checkVideoLayout(
  value: unknown,
  path: string,
  registry: StyleRegistry | null,
): void {
  const fields = object(value, path, ['elements']);
  const elements = list(fields.elements, `${path}.elements`, MAX_LAYOUT_ELEMENTS);
  const ids = new Set<string>();
  let playfields = 0;
  let added = 0;
  elements.forEach((element, index) => {
    const at = `${path}.elements[${index}]`;
    const { id, type } = checkElement(element, at, registry);
    if (ids.has(id)) fail(`${at}.id`, 'different from the other elements');
    ids.add(id);
    if (type === 'playfield') playfields += 1;
    if (ELEMENT_TYPE_INFO[type].userAdded && ++added > MAX_ADDED_ELEMENTS) {
      fail(`${path}.elements`, `a list with at most ${MAX_ADDED_ELEMENTS} added elements`);
    }
  });
  if (playfields !== 1) fail(`${path}.elements`, 'a list with exactly one playfield');
}
