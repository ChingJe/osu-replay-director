/**
 * What the renderer makes of a version 1 layout (`ExportLook.elements`), for the tests that
 * check that a migrated job draws what it did.
 */
import { BUILTIN_ELEMENTS } from '../packages/core/src/layout/layout.ts';
import type { LegacyElements } from '../packages/core/src/layout/legacy-elements.ts';

/**
 * `elements` with every built-in element listed (an entry for each, its default where
 * `elements` has none), the boxes of the skin's elements and the ids that are not built-in
 * elements left out: what the renderer makes of a version 1 layout (two layouts it draws the
 * same have the same complete form).
 */
export function completeLegacy(elements: Readonly<LegacyElements>): LegacyElements {
  const complete: LegacyElements = {};
  for (const element of BUILTIN_ELEMENTS) {
    if (element.type === 'playfield') continue;
    const given = Object.hasOwn(elements, element.id) ? elements[element.id] : undefined;
    const visible = given?.visible ?? element.visible;
    // The skin's elements are where the skin puts them, whatever box is given.
    const rect = element.rect === null ? null : (given?.rect ?? element.rect);
    complete[element.id] = rect === null ? { visible } : { visible, rect: { ...rect } };
  }
  return complete;
}
