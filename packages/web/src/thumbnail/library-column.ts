/**
 * The thumbnail editor's left column: the style (the picker shared with every other style
 * section: each style a live tile drawn with the data and theme of now), the layers to add, and
 * the layers, top first, in the studio's layer rows, with the style's own row, locked, at the
 * bottom.
 */

import { THUMBNAIL_LIMITS, THUMBNAIL_TYPE_NAMES } from '@ord/core';
import type { AddableThumbnailType, ThumbnailElement } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { layerRow } from '../ui/layer-row.ts';
import type { LayerDrag } from '../ui/layer-row.ts';
import type { ThumbnailScene } from './render.ts';

/** The id the style's own row is selected by (a layer's id is `user-` and a number). */
export const STYLE_LAYER = 'style';

export interface LibraryColumnConfig {
  /** The scene drawn now. */
  scene(): ThumbnailScene;
  /** The selected layer's id, or {@link STYLE_LAYER}. */
  selected(): string;
  select(id: string): void;
  /** The style picker for the design now. */
  picker(): HTMLElement;
  /** The name of the style in use, for the style's row. */
  styleName(): string;
  add(type: AddableThumbnailType): void;
  toggle(element: ThumbnailElement, kind: 'visible' | 'locked'): void;
  /** Shows or hides the style's picture. */
  toggleStyle(): void;
  rename(element: ThumbnailElement, name: string): void;
  /** Moves the layer `moved` to where the layer `onto` is in the order. */
  reorder(moved: string, onto: string): void;
}

const ADD_BUTTONS: readonly { type: AddableThumbnailType; label: string; icon: IconName | null }[] =
  [
    { type: 'text', label: 'Text', icon: null },
    { type: 'image', label: 'Image…', icon: 'user' },
    { type: 'rect', label: 'Rectangle', icon: 'layout-grid' },
    { type: 'badge', label: 'Badge', icon: 'star' },
    { type: 'mods', label: 'Mods', icon: 'sliders-horizontal' },
  ];

export class LibraryColumn {
  readonly element: HTMLElement;
  private readonly config: LibraryColumnConfig;
  private readonly styles: HTMLElement;
  private readonly layers: HTMLElement;
  private readonly addButtons: HTMLButtonElement[];
  private readonly drag: LayerDrag = { id: null };
  /** What the picker was drawn for (the design's style, the data, the theme…): drawn again only when it changes. */
  private drawnFor = '';

  constructor(config: LibraryColumnConfig) {
    this.config = config;
    this.styles = el('div', { class: 'thumb-styles', attrs: { 'data-thumb': 'styles' } });
    this.layers = el('div', { class: 'thumb-layers', attrs: { 'data-thumb': 'layers' } });
    this.addButtons = ADD_BUTTONS.map(({ type, label, icon: name }) => {
      const button = el(
        'button',
        { class: 'btn btn--sm', attrs: { type: 'button', 'data-thumb-add': type } },
        [name === null ? el('b', { class: 'thumb-add__t', text: 'T' }) : icon(name, 'sm'), label],
      );
      button.addEventListener('click', () => config.add(type));
      return button;
    });
    const add = el('div', { class: 'thumb-add' }, this.addButtons);
    this.element = el('section', { class: 'studio-panel thumb-lib' }, [
      el('div', { class: 'studio-panel__head' }, [
        el('span', { class: 'studio-panel__title', text: 'Thumbnail' }),
      ]),
      el('div', { class: 'studio-panel__body' }, [
        this.styles,
        el('div', { class: 'studio-sec', text: 'Add' }),
        add,
        el('div', { class: 'studio-sec', text: 'Layers · top first' }),
        this.layers,
      ]),
    ]);
  }

  /**
   * Draws the column again; `full`: the design has no room for another layer; `key` is what the
   * picker's tiles are drawn from (they are drawn again only when it changes).
   */
  update(full: boolean, key: string): void {
    const scene = this.config.scene();
    if (key !== this.drawnFor) {
      this.drawnFor = key;
      this.styles.replaceChildren(this.config.picker());
    }
    for (const button of this.addButtons) {
      button.disabled = full;
      if (full) button.dataset.tip = `A thumbnail has at most ${THUMBNAIL_LIMITS.layers} layers`;
      else delete button.dataset.tip;
    }
    if (this.layers.querySelector('input:focus') !== null) return;
    this.layers.replaceChildren(
      ...[...scene.design.layers].reverse().map((element) => this.layerRow(element)),
      this.styleRow(scene.design.styleHidden),
    );
  }

  /** Draws the picker again on the next `update` (its fonts or pictures have loaded). */
  redrawStyles(): void {
    this.drawnFor = '';
  }

  /** The style's own row: locked, it can be hidden but not moved, renamed or unlocked. */
  private styleRow(hidden: boolean): HTMLElement {
    const { config } = this;
    return layerRow({
      id: STYLE_LAYER,
      name: `Style · ${config.styleName()}`,
      detail: 'Style',
      selected: config.selected() === STYLE_LAYER,
      visible: !hidden,
      locked: true,
      canHide: true,
      select: () => config.select(STYLE_LAYER),
      toggle: (kind) => {
        if (kind === 'visible') config.toggleStyle();
      },
      rename: () => this.redraw(),
      redraw: () => this.redraw(),
    });
  }

  private redraw(): void {
    this.update(this.addButtons[0]?.disabled ?? false, this.drawnFor);
  }

  private layerRow(element: ThumbnailElement): HTMLElement {
    const { config } = this;
    return layerRow({
      id: element.id,
      name: element.name,
      detail: THUMBNAIL_TYPE_NAMES[element.type],
      selected: config.selected() === element.id,
      visible: !element.hidden,
      locked: element.locked,
      canHide: true,
      drag: this.drag,
      select: () => config.select(element.id),
      toggle: (kind) => config.toggle(element, kind),
      rename: (name) => config.rename(element, name),
      redraw: () => this.redraw(),
      drop: (moved) => config.reorder(moved, element.id),
    });
  }
}
