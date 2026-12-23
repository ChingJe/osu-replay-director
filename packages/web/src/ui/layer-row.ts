/**
 * A row of a layers list, shared by the studio's layers and the thumbnail editor's: the eye that
 * shows or hides the element, the lock, its name (renamed in place on a double-click: Enter
 * keeps the name, Esc takes it back) and a faint detail (its style or kind). A row can be
 * dragged onto another to change the order.
 */

import { el } from '../dom.ts';
import { icon } from './icons.ts';

/** The row being dragged in one list (shared by its rows); null when none is. */
export interface LayerDrag {
  id: string | null;
}

export interface LayerRowConfig {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly selected: boolean;
  readonly visible: boolean;
  readonly locked: boolean;
  /** Whether the element can be hidden (its eye is disabled otherwise). */
  readonly canHide: boolean;
  /** The lock is always on and cannot be turned (its toggle is shown, not usable); this is its tip. */
  readonly lockedFor?: string;
  /**
   * Why the element is not drawn in the picture, when it is not: the row is muted and carries an
   * alert mark with this as its tip.
   */
  readonly undrawn?: string;
  /** The list's drag; without it, rows are not dragged. */
  readonly drag?: LayerDrag;
  select(): void;
  /** Turns the element's visibility or lock (named by the action, e.g. "Hide"). */
  toggle(kind: 'visible' | 'locked', label: string): void;
  /** Renames the element (`name` is trimmed, and not its name now; empty for its default name). */
  rename(name: string): void;
  /** A rename was taken back: the row is drawn again as it was. */
  redraw(): void;
  /** The row `moved` was dropped on this one. */
  drop?(moved: string): void;
}

/** Longest name typed in a row. */
const MAX_NAME = 80;

export function layerRow(config: LayerRowConfig): HTMLElement {
  const toggle = (
    kind: 'visible' | 'locked',
    on: boolean,
    iconName: 'eye' | 'eye-off' | 'lock',
    label: string,
    disabled: boolean,
    tip?: string,
  ): HTMLButtonElement => {
    const button = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm studio-layer__toggle',
        attrs: {
          type: 'button',
          'aria-label': label,
          'aria-pressed': String(on),
          'data-toggle': kind,
          ...(tip === undefined ? {} : { 'data-tip': tip }),
          ...(disabled ? { disabled: '' } : {}),
        },
      },
      [icon(iconName, 'sm')],
    );
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      config.toggle(kind, label);
    });
    return button;
  };
  const title = el('span', { class: 'studio-layer__name', text: config.name });
  const { drag } = config;
  const row = el(
    'div',
    {
      class: 'studio-layer',
      attrs: {
        ...(drag === undefined ? {} : { draggable: 'true' }),
        'aria-selected': String(config.selected),
        'data-layer': config.id,
        'data-focus-key': config.id,
        'data-hidden': String(!config.visible),
        ...(config.undrawn === undefined ? {} : { 'data-undrawn': 'true' }),
      },
    },
    [
      toggle(
        'visible',
        config.visible,
        config.visible ? 'eye' : 'eye-off',
        config.visible ? 'Hide' : 'Show',
        !config.canHide,
      ),
      toggle(
        'locked',
        config.locked,
        'lock',
        config.locked ? 'Unlock' : 'Lock',
        config.lockedFor !== undefined,
        config.lockedFor,
      ),
      title,
      el('span', { class: 'studio-layer__style' }, [
        config.undrawn === undefined
          ? null
          : el(
              'span',
              {
                class: 'studio-layer__undrawn',
                attrs: { 'data-tip': config.undrawn, 'aria-label': config.undrawn },
              },
              [icon('circle-alert', 'sm')],
            ),
        config.detail,
      ]),
    ],
  );
  row.addEventListener('click', () => config.select());
  title.addEventListener('dblclick', () => rename(config, title));
  if (drag !== undefined) {
    row.addEventListener('dragstart', (event) => {
      drag.id = config.id;
      event.dataTransfer?.setData('text/plain', config.id);
    });
    row.addEventListener('dragover', (event) => {
      if (drag.id !== null && drag.id !== config.id) event.preventDefault();
    });
    row.addEventListener('drop', (event) => {
      event.preventDefault();
      const moved = drag.id;
      drag.id = null;
      if (moved !== null && moved !== config.id) config.drop?.(moved);
    });
    row.addEventListener('dragend', () => (drag.id = null));
  }
  return row;
}

/** Puts a field in place of the row's name to rename it. */
function rename(config: LayerRowConfig, title: HTMLElement): void {
  const input = el('input', {
    class: 'studio-layer__input',
    attrs: {
      type: 'text',
      value: config.name,
      maxlength: String(MAX_NAME),
      'aria-label': 'Name',
      'data-takes-esc': '',
    },
  });
  let done = false;
  const finish = (save: boolean): void => {
    if (done) return;
    done = true;
    input.blur();
    const name = input.value.trim();
    if (save && name !== config.name) config.rename(name);
    else config.redraw();
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  title.replaceWith(input);
  input.focus();
  input.select();
}
