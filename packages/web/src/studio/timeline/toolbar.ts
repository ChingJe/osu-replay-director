/**
 * The timeline's toolbar, on one line: each button is an icon (with its name and key in the tip)
 * and, when there is room, its name beside it. When the line is too narrow the names go first,
 * then the less used buttons move into the "⋯" menu, one by one: Preview, Ungroup, Group, Link,
 * Loop, Start here and End here. The selection and razor tools, Undo and Redo, Split, Snap and the
 * zoom always stay. The video's length is at the right end, after the status line. The menu also has the height of the
 * tracks (compact or regular).
 */

import { el } from '../../dom.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { linkKeyUnlinks } from './actions.ts';
import { hideUntilFits } from './toolbar-fit.ts';
import { VIDEO_ENDS } from './video-ends.ts';

/** What the buttons do. */
export interface ToolbarHandlers {
  select(): void;
  razor(): void;
  split(): void;
  videoEnd(which: 'start' | 'end'): void;
  snap(): void;
  loop(): void;
  link(): void;
  group(): void;
  ungroup(): void;
  zoomOut(): void;
  zoomIn(): void;
  fit(): void;
  /** The tracks' height: whether they are compact, and switching it. */
  compact(): boolean;
  setCompact(compact: boolean): void;
}

/** What the studio adds to the toolbar. */
export interface StudioTools {
  readonly undo: HTMLButtonElement;
  readonly redo: HTMLButtonElement;
  readonly preview: HTMLButtonElement;
  readonly length: HTMLElement;
}

export interface Toolbar {
  readonly element: HTMLElement;
  /** The buttons by their name (`data-studio`). */
  readonly buttons: ReadonlyMap<string, HTMLButtonElement>;
  /** Fits the buttons to the width now (the line was resized, or a button changed). */
  fit(): void;
}

/** A button of the toolbar: an icon and its name. */
function tool(
  name: string,
  label: string,
  tip: string,
  iconName: IconName,
  shortcut: string | null,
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
        ...(shortcut === null ? {} : { 'data-tip-shortcut': shortcut }),
        ...(pressed === undefined ? {} : { 'aria-pressed': String(pressed) }),
      },
    },
    [icon(iconName, 'sm'), el('span', { class: 'tl-tool__label', text: label })],
  );
}

/** A thing in the toolbar that can move into the menu; `order` 0 never does. */
interface Fitting {
  readonly node: HTMLElement;
  readonly order: number;
  menu(): DropdownItem;
}

export function buildToolbar(
  handlers: ToolbarHandlers,
  extra: StudioTools & { readonly status: HTMLElement },
): Toolbar {
  const buttons = new Map<string, HTMLButtonElement>();
  const fitting: Fitting[] = [];
  const make = (
    name: string,
    label: string,
    tip: string,
    iconName: IconName,
    shortcut: string | null,
    onClick: () => void,
    options: { pressed?: boolean; order?: number } = {},
  ): HTMLButtonElement => {
    const button = tool(name, label, tip, iconName, shortcut, options.pressed);
    const off = (): boolean => button.getAttribute('aria-disabled') === 'true';
    button.addEventListener('click', () => {
      if (!off()) onClick();
    });
    buttons.set(name, button);
    if (options.order !== undefined) {
      fitting.push({
        node: button,
        order: options.order,
        menu: () => ({
          name,
          label,
          icon: iconName,
          run: () => button.click(),
          ...(off() ? { disabled: true, tip: button.dataset.tip! } : {}),
        }),
      });
    }
    return button;
  };
  const videoEnd = (which: 'start' | 'end', order: number): HTMLButtonElement => {
    const { name, button, tip, icon, shortcut } = VIDEO_ENDS[which];
    return make(name, button, tip, icon, shortcut, () => handlers.videoEnd(which), { order });
  };
  const divider = (): HTMLElement =>
    el('span', { class: 'tl-divider', attrs: { 'aria-hidden': 'true' } });
  const more = el('button', {
    class: 'btn btn--ghost btn--sm tl-tool tl-more',
    attrs: {
      type: 'button',
      'data-studio': 'more',
      'data-tip': 'More tools',
      'aria-label': 'More tools',
    },
  });
  more.append(icon('ellipsis', 'sm'));
  extra.length.classList.add('tl-length');
  const element = el('div', { class: 'studio-tl__tools' }, [
    extra.undo,
    extra.redo,
    divider(),
    make(
      'select-tool',
      'Select',
      'Selection tool',
      'mouse-pointer',
      'studio.selectTool',
      handlers.select,
      { pressed: true },
    ),
    make(
      'razor-tool',
      'Razor',
      'Razor tool: click a clip to split it (Shift: cut every unlocked track)',
      'scissors',
      'studio.razorTool',
      handlers.razor,
      { pressed: false },
    ),
    make(
      'split',
      'Split',
      'Split the selected clips at the playhead (Alt: only this side of a link)',
      'split',
      'studio.split',
      handlers.split,
    ),
    videoEnd('start', 9),
    videoEnd('end', 10),
    make('snap', 'Snap', 'Snapping on / off', 'magnet', 'studio.snap', handlers.snap, {
      pressed: true,
    }),
    make('loop', 'Loop', 'Loop between In and Out', 'repeat', 'studio.loop', handlers.loop, {
      pressed: false,
      order: 8,
    }),
    make(
      'link',
      'Link',
      'Link the selected clips (video and audio, any number), or take them out of their links',
      'link',
      'studio.link',
      handlers.link,
      { order: 7 },
    ),
    make('group', 'Group', 'Group the selected tracks', 'folder', null, handlers.group, {
      order: 6,
    }),
    make(
      'ungroup',
      'Ungroup',
      'Ungroup the selected group',
      'folder-open',
      'studio.ungroup',
      handlers.ungroup,
      { order: 5 },
    ),
    divider(),
    make('zoom-out', 'Zoom out', 'Zoom out', 'zoom-out', 'studio.zoomOut', handlers.zoomOut),
    make('zoom-in', 'Zoom in', 'Zoom in', 'zoom-in', 'studio.zoomIn', handlers.zoomIn),
    make('fit', 'Fit', 'Fit the whole video', 'maximize', 'studio.zoomFit', handlers.fit),
    divider(),
    extra.preview,
    more,
    extra.status,
    extra.length,
  ]);
  fitting.push({
    node: extra.preview,
    order: 4,
    menu: () => ({
      name: 'preview',
      label: 'Preview the whole video',
      icon: 'play',
      run: () => extra.preview.click(),
    }),
  });
  const hidden = (item: Fitting): boolean => item.node.hidden === true;
  const fit = (): void => {
    if (!element.isConnected || element.clientWidth === 0) return;
    for (const item of fitting) item.node.hidden = false;
    element.classList.remove('tl-tools--icons');
    const fits = (): boolean => element.scrollWidth <= element.clientWidth + 1;
    if (fits()) return;
    element.classList.add('tl-tools--icons');
    const hide = hideUntilFits(
      fitting.map((item) => item.order),
      (hidden) => {
        fitting.forEach((item, index) => {
          item.node.hidden = hidden.has(index);
        });
        return fits();
      },
    );
    fitting.forEach((item, index) => {
      item.node.hidden = hide.has(index);
    });
  };
  more.addEventListener('click', () => {
    const rest = fitting.filter(hidden).sort((a, b) => a.order - b.order);
    const items: DropdownItem[] = [
      ...rest.map((item) => item.menu()),
      {
        name: 'track-height',
        label: handlers.compact() ? 'Regular track height' : 'Compact track height',
        icon: 'arrow-up-down',
        run: () => handlers.setCompact(!handlers.compact()),
      },
    ];
    const box = more.getBoundingClientRect();
    openContextMenu(items, box.left, box.bottom + 4, element);
  });
  new ResizeObserver(fit).observe(element);
  return { element, buttons, fit };
}

/** The Link button says what its key does now: it unlinks when every selected clip is linked. */
export function updateLinkTool(
  buttons: ReadonlyMap<string, HTMLButtonElement>,
  state: StudioState,
): void {
  const label = buttons.get('link')!.querySelector('span')!;
  label.textContent = linkKeyUnlinks(state, state.selected.clips) ? 'Unlink' : 'Link';
}
