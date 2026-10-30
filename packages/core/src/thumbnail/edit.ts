/**
 * Editing a thumbnail design: applying a template (which keeps the elements the user added,
 * whose ids start with `user-`), adding elements with their defaults, and resetting an element
 * to how it was before it was styled.
 */

import { copyData } from '../field-checks.ts';
import { THUMBNAIL_LIMITS } from './design.ts';
import type { ThumbnailDesign, ThumbnailElement, ThumbnailElementType } from './design.ts';
import {
  badgeElement,
  imageElement,
  modsElement,
  rectElement,
  templateDesign,
  textElement,
  thumbnailTemplate,
} from './templates.ts';

/** The prefix of the ids of the elements the user adds. */
const USER_PREFIX = 'user-';

/** Whether the element `id` was added by the user (not by a template). */
export function isUserElement(id: string): boolean {
  return id.startsWith(USER_PREFIX);
}

/**
 * `design` laid out by the template `id`: the template's elements, then the user's own (in
 * their order, as many as the limit leaves room for), with the fields as they were.
 */
export function applyTemplate(design: Readonly<ThumbnailDesign>, id: string): ThumbnailDesign {
  const fresh = templateDesign(id);
  // The user's own elements that fit beside the template's within the limit (the topmost are
  // left out first).
  const room = Math.max(0, THUMBNAIL_LIMITS.elements - fresh.elements.length);
  const own = design.elements.filter((element) => isUserElement(element.id)).slice(0, room);
  return {
    templateId: fresh.templateId,
    elements: [...fresh.elements, ...copyData(own)],
    fields: copyData(design.fields),
  };
}

/** A new id for an element the user adds to `design`. */
export function newElementId(design: Readonly<ThumbnailDesign>): string {
  let highest = 0;
  for (const element of design.elements) {
    const number = Number(element.id.slice(USER_PREFIX.length));
    if (isUserElement(element.id) && Number.isInteger(number)) highest = Math.max(highest, number);
  }
  return `${USER_PREFIX}${highest + 1}`;
}

/** The kinds of element the user adds. */
export const ADDABLE_THUMBNAIL_TYPES = ['text', 'image', 'rect', 'badge', 'mods'] as const;
export type AddableThumbnailType = (typeof ADDABLE_THUMBNAIL_TYPES)[number];

/** What each kind of element is called. */
export const THUMBNAIL_TYPE_NAMES: Readonly<Record<ThumbnailElementType, string>> = Object.freeze({
  bg: 'Background',
  text: 'Text',
  rect: 'Rectangle',
  badge: 'Badge',
  mods: 'Mods',
  image: 'Image',
});

/** A new element of `type` called `name`, as the user adds it about the middle of the canvas. */
export function newElement(type: AddableThumbnailType, id: string, name: string): ThumbnailElement {
  switch (type) {
    case 'text':
      return textElement(id, name, [440, 320, 400], 'New text', { size: 64, align: 'center' });
    case 'rect':
      return rectElement(id, name, [540, 260, 200, 200], {
        fill: { kind: 'solid', colour: 'accent' },
        alpha: 0.85,
        radius: 18,
      });
    case 'badge':
      return badgeElement(id, name, [560, 330, 54], {
        source: 'custom',
        text: 'GG',
        byStatus: false,
      });
    case 'mods':
      return modsElement(id, name, [440, 337, 400, 46], { align: 'center' });
    case 'image':
      return imageElement(id, name, [520, 230, 240, 240], { shape: 'square', border: 0 });
  }
}

/**
 * `element` as it was before it was styled: a template's element as its template has it, one
 * the user added with the defaults of its kind (keeping its place, size, name and picture).
 * Null when it cannot be reset (a template's element its template no longer has).
 */
export function resetElement(
  design: Readonly<ThumbnailDesign>,
  element: Readonly<ThumbnailElement>,
): ThumbnailElement | null {
  if (!isUserElement(element.id)) {
    const original = thumbnailTemplate(design.templateId)
      ?.elements()
      .find((entry) => entry.id === element.id);
    return original ?? null;
  }
  if (element.type === 'bg') return null;
  const fresh = newElement(element.type, element.id, element.name);
  const kept = { x: element.x, y: element.y, w: element.w, h: element.h };
  if (fresh.type === 'image' && element.type === 'image') {
    return { ...fresh, ...kept, source: copyData(element.source) };
  }
  if (fresh.type === 'text' && element.type === 'text') {
    return { ...fresh, ...kept, text: element.text };
  }
  return { ...fresh, ...kept } as ThumbnailElement;
}
