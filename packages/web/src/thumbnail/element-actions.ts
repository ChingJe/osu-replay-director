/**
 * The actions of a thumbnail element (the buttons over its properties, its menu on the canvas
 * and its keys): reset, duplicate, hide, to the front or back, delete; each as the design it
 * makes, the step's label and what the user is told.
 */

import { THUMBNAIL_LIMITS, resetElement } from '@ord/core';
import type { ThumbnailDesign, ThumbnailElement } from '@ord/core';
import type { DropdownItem } from '../ui/dropdown.ts';
import type { ToastKind } from '../messages.ts';
import { deleteElement, duplicateElement, moveInOrder, updateElement } from './design-edit.ts';
import type { ElementAction } from './property-editor.ts';

/** What an action does: the design it makes (one step called `label`), and what is told. */
export interface ActionResult {
  readonly design?: ThumbnailDesign;
  readonly label?: string;
  readonly told?: string;
  readonly kind?: ToastKind;
  /** The element to select after it (a duplicate). */
  readonly select?: string;
}

/** What `action` does to `element` of `design`. */
export function elementAction(
  design: Readonly<ThumbnailDesign>,
  element: Readonly<ThumbnailElement>,
  action: ElementAction,
): ActionResult {
  const { name } = element;
  if (action === 'reset') {
    const reset = resetElement(design, element);
    return reset === null
      ? { told: 'This element is not in its template any more.', kind: 'warning' }
      : {
          design: updateElement(design, element.id, reset),
          label: `Reset ${name}`,
          told: `Reset ${name}`,
        };
  }
  if (element.type === 'bg') return {};
  switch (action) {
    case 'duplicate': {
      const copy = duplicateElement(design, element.id);
      return copy === null
        ? {
            told: `A thumbnail has at most ${THUMBNAIL_LIMITS.elements} elements.`,
            kind: 'warning',
          }
        : { design: copy.design, label: `Duplicate ${name}`, select: copy.id };
    }
    case 'hide':
      return {
        design: updateElement(design, element.id, { hidden: true }),
        label: `Hide ${name}`,
        told: `${name} is hidden: show it again in the layers`,
      };
    case 'front':
      return {
        design: moveInOrder(design, element.id, design.elements.length),
        label: `Bring ${name} to the front`,
      };
    case 'back':
      return { design: moveInOrder(design, element.id, 0), label: `Send ${name} to the back` };
    case 'delete':
      return {
        design: deleteElement(design, element.id),
        label: `Delete ${name}`,
        told: `Deleted ${name} · Ctrl+Z undoes it`,
      };
  }
}

/** The items of `element`'s menu on the canvas; `run` does one. */
export function elementMenu(
  element: Readonly<ThumbnailElement>,
  full: boolean,
  run: (action: ElementAction | 'edit') => void,
): DropdownItem[] {
  const item = (
    label: string,
    icon: DropdownItem['icon'],
    name: ElementAction | 'edit',
    extra: Partial<DropdownItem> = {},
  ): DropdownItem => ({ label, icon, name, run: () => run(name), ...extra });
  const items = [item('Reset', 'rotate-ccw', 'reset')];
  if (element.type === 'text' || element.type === 'badge') {
    items.push(item('Edit text', 'pencil', 'edit', { note: 'Double-click' }));
  }
  if (element.type === 'bg') return items;
  items.push(
    item('Bring to front', 'arrow-up', 'front'),
    item('Send to back', 'arrow-down', 'back'),
    item('Hide', 'eye-off', 'hide', { note: 'H' }),
    item('Duplicate', 'copy', 'duplicate', {
      note: full ? `At most ${THUMBNAIL_LIMITS.elements} elements` : 'Ctrl+D',
      disabled: full,
    }),
    item('Delete', 'trash-2', 'delete', { note: 'Del', danger: true }),
  );
  return items;
}
