/**
 * The layout of version 1 export jobs (`ExportLook.elements`): whether each built-in element
 * shows and, for the application's widgets, its box, by the element's id; an element not listed
 * keeps its default, and ids the renderer does not know are ignored. These functions convert it
 * to a layout and back, so that version 1 jobs keep rendering as they did.
 */

import { BUILTIN_ELEMENTS, defaultLayout } from './layout.ts';
import type { VideoLayout } from './layout.ts';
import type { LayoutRect } from './resolution.ts';

/** One entry of a version 1 layout. */
export interface LegacyPlacement {
  visible: boolean;
  rect?: LayoutRect;
}

export type LegacyElements = Record<string, LegacyPlacement>;

/**
 * The layout a version 1 job's `elements` stand for: every built-in element at its defaults,
 * with what `elements` sets of it (whether it shows, its box). The playfield always shows; the
 * boxes of the skin's elements and ids that are not built-in elements are left out, as the
 * renderer always ignored them.
 */
export function layoutFromLegacy(elements: Readonly<LegacyElements>): VideoLayout {
  const layout = defaultLayout();
  for (const element of layout.elements) {
    if (element.type === 'playfield' || !Object.hasOwn(elements, element.id)) continue;
    const placement = elements[element.id]!;
    element.visible = placement.visible;
    // The skin's elements are where the skin puts them; version 1 ignored their boxes.
    if (placement.rect !== undefined && element.rect !== null) element.rect = { ...placement.rect };
  }
  return layout;
}

/**
 * The version 1 view of a layout: each built-in element (but the playfield) found in it, by
 * its id, with whether it shows and its box when it has one. What version 1 cannot hold
 * (elements the user added, other styles, option values, rotation, opacity, anchors, the order
 * and scenes other than the gameplay) is left out; a built-in element not in the layout, or
 * not in the gameplay, is hidden.
 *
 * @internal The tests hold migrated layouts to it: a version 1 layout comes back from its
 * migration as it was.
 */
export function legacyFromLayout(layout: VideoLayout): LegacyElements {
  const elements: LegacyElements = {};
  for (const { id, type } of BUILTIN_ELEMENTS) {
    if (type === 'playfield') continue;
    const placed = layout.elements.find((element) => element.id === id);
    if (placed === undefined || !placed.scenes.includes('gameplay')) {
      elements[id] = { visible: false };
      continue;
    }
    elements[id] =
      placed.rect === null
        ? { visible: placed.visible }
        : { visible: placed.visible, rect: { ...placed.rect } };
  }
  return elements;
}
