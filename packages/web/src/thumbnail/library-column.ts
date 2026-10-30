/**
 * The thumbnail editor's left column: the templates (each a live miniature with the data and
 * accent of now, and the tile that saves the current design as a style), the elements to add,
 * and the layers, top first, in the studio's layer rows.
 */

import {
  THUMBNAIL_LIMITS,
  THUMBNAIL_TEMPLATES,
  THUMBNAIL_FRAME,
  THUMBNAIL_TYPE_NAMES,
  templateDesign,
} from '@ord/core';
import type { AddableThumbnailType, ThumbnailDesign, ThumbnailElement } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import { layerRow } from '../studio/layer-row.ts';
import type { LayerDrag } from '../studio/layer-row.ts';
import { renderThumbnail } from './render.ts';
import type { ThumbnailScene } from './render.ts';

/** The size of a template's miniature, CSS pixels. */
const MINI_WIDTH = 104;

export interface LibraryColumnConfig {
  /** The scene drawn now (the miniatures take its data and accent). */
  scene(): ThumbnailScene;
  selected(): string | null;
  select(id: string): void;
  applyTemplate(id: string): void;
  saveStyle(): void;
  add(type: AddableThumbnailType): void;
  toggle(element: ThumbnailElement, kind: 'visible' | 'locked'): void;
  rename(element: ThumbnailElement, name: string): void;
  /** Moves the element `moved` to where the element `onto` is in the order. */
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
  private readonly templates: HTMLElement;
  private readonly layers: HTMLElement;
  private readonly addButtons: HTMLButtonElement[];
  private readonly drag: LayerDrag = { id: null };
  /** The miniatures' key (data, accent and design): drawn again only when it changes. */
  private drawnFor = '';

  constructor(config: LibraryColumnConfig) {
    this.config = config;
    this.templates = el('div', { class: 'thumb-templates' });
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
        el('div', { class: 'studio-sec', text: 'Templates' }),
        this.templates,
        el('div', { class: 'studio-sec', text: 'Add' }),
        add,
        el('div', { class: 'studio-sec', text: 'Layers · top first' }),
        this.layers,
      ]),
    ]);
  }

  /** Draws the column again; `full`: the design has no room for another element. */
  update(full: boolean): void {
    const scene = this.config.scene();
    this.drawTemplates(scene);
    for (const button of this.addButtons) {
      button.disabled = full;
      if (full)
        button.dataset.tip = `A thumbnail has at most ${THUMBNAIL_LIMITS.elements} elements`;
      else delete button.dataset.tip;
    }
    if (this.layers.querySelector('input:focus') !== null) return;
    this.layers.replaceChildren(
      ...[...scene.design.elements].reverse().map((element) => this.layerRow(element)),
    );
  }

  /** Draws the miniatures again (their fonts have loaded). */
  redrawTemplates(): void {
    this.drawnFor = '';
    this.drawTemplates(this.config.scene());
  }

  private drawTemplates(scene: ThumbnailScene): void {
    const key = JSON.stringify([scene.data, scene.accent, scene.design.templateId]);
    const current = scene.design.templateId;
    if (key === this.drawnFor) {
      for (const tile of this.templates.querySelectorAll<HTMLElement>('[data-thumb-template]')) {
        tile.setAttribute('aria-pressed', String(tile.dataset.thumbTemplate === current));
      }
      return;
    }
    this.drawnFor = key;
    const ratio = window.devicePixelRatio || 1;
    const scale = (MINI_WIDTH / THUMBNAIL_FRAME.width) * ratio;
    const tiles = THUMBNAIL_TEMPLATES.map((template) => {
      const canvas = el('canvas', {
        attrs: {
          width: String(Math.round(THUMBNAIL_FRAME.width * scale)),
          height: String(Math.round(THUMBNAIL_FRAME.height * scale)),
        },
      });
      const context = canvas.getContext('2d');
      const design: ThumbnailDesign = {
        ...templateDesign(template.id),
        fields: scene.design.fields,
      };
      if (context !== null) renderThumbnail(context, { ...scene, design }, scale);
      const tile = el(
        'button',
        {
          class: 'thumb-template',
          attrs: {
            type: 'button',
            'aria-pressed': String(template.id === current),
            'data-thumb-template': template.id,
          },
        },
        [canvas, el('span', { text: template.name })],
      );
      tile.addEventListener('click', () => this.config.applyTemplate(template.id));
      return tile;
    });
    const save = el(
      'button',
      {
        class: 'thumb-template thumb-template--save',
        attrs: { type: 'button', 'data-thumb': 'save-style-tile' },
      },
      [icon('download', 'sm'), el('span', { text: 'Save as style…' })],
    );
    save.addEventListener('click', () => this.config.saveStyle());
    this.templates.replaceChildren(...tiles, save);
  }

  private layerRow(element: ThumbnailElement): HTMLElement {
    const { config } = this;
    return layerRow({
      id: element.id,
      name: element.name,
      detail: THUMBNAIL_TYPE_NAMES[element.type],
      selected: config.selected() === element.id,
      visible: !element.hidden,
      locked: element.locked || element.type === 'bg',
      canHide: true,
      drag: this.drag,
      select: () => config.select(element.id),
      toggle: (kind) => config.toggle(element, kind),
      rename: (name) => config.rename(element, name),
      redraw: () => this.update(this.addButtons[0]?.disabled ?? false),
      drop: (moved) => config.reorder(moved, element.id),
    });
  }
}
