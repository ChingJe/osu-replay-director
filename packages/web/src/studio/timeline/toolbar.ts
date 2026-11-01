/**
 * The timeline's toolbar: the tool, split, snapping, loop, link, group, zoom and the Draw order
 * list, then whatever the studio adds (undo, redo, the video's length…).
 */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';

/** What the buttons do. */
export interface ToolbarHandlers {
  select(): void;
  razor(): void;
  split(): void;
  snap(): void;
  loop(): void;
  link(): void;
  sync(): void;
  group(): void;
  ungroup(): void;
  zoomOut(): void;
  zoomIn(): void;
  fit(): void;
  order(): void;
}

export interface Toolbar {
  readonly element: HTMLElement;
  /** The buttons by their name (`data-studio`). */
  readonly buttons: ReadonlyMap<string, HTMLButtonElement>;
}

/** A button of the toolbar. */
function tool(
  name: string,
  label: string,
  tip: string,
  iconName: IconName | null,
  pressed?: boolean,
): HTMLButtonElement {
  return el(
    'button',
    {
      class: 'btn btn--ghost btn--sm tl-tool',
      attrs: {
        type: 'button',
        'data-studio': name,
        'data-tip': tip,
        'aria-label': label,
        ...(pressed === undefined ? {} : { 'aria-pressed': String(pressed) }),
      },
    },
    [iconName === null ? null : icon(iconName, 'sm'), el('span', { text: label })],
  );
}

export function buildToolbar(handlers: ToolbarHandlers, extra: readonly HTMLElement[]): Toolbar {
  const buttons = new Map<string, HTMLButtonElement>();
  const make = (
    name: string,
    label: string,
    tip: string,
    iconName: IconName | null,
    onClick: () => void,
    pressed?: boolean,
  ): HTMLButtonElement => {
    const button = tool(name, label, tip, iconName, pressed);
    button.addEventListener('click', onClick);
    buttons.set(name, button);
    return button;
  };
  const element = el('div', { class: 'studio-tl__tools' }, [
    make('select-tool', 'Select', 'Selection tool', 'mouse-pointer', handlers.select, true),
    make(
      'razor-tool',
      'Razor',
      'Razor tool: click a clip to split it',
      'scissors',
      handlers.razor,
      false,
    ),
    make(
      'split',
      'Split',
      'Split the selected clips at the playhead (Alt: only this side of a link)',
      null,
      handlers.split,
    ),
    make('snap', 'Snap', 'Snapping on / off', 'magnet', handlers.snap, true),
    make('loop', 'Loop', 'Loop between In and Out', 'repeat', handlers.loop, false),
    make(
      'link',
      'Link',
      'Link the selected video and audio clips, or unlink the selected clip',
      'link',
      handlers.link,
    ),
    make(
      'sync',
      'Into sync',
      'Move into sync: the sound moves to match the picture',
      null,
      handlers.sync,
    ),
    make('group', 'Group', 'Group the selected tracks', null, handlers.group),
    make('ungroup', 'Ungroup', 'Ungroup the selected group', null, handlers.ungroup),
    make('zoom-out', '−', 'Zoom out', null, handlers.zoomOut),
    make('zoom-in', '+', 'Zoom in', null, handlers.zoomIn),
    make('fit', 'Fit', 'Fit the whole video', null, handlers.fit),
    make(
      'draw-order',
      'Draw order',
      'The order the video tracks are drawn in',
      null,
      handlers.order,
    ),
    ...extra,
  ]);
  return { element, buttons };
}
