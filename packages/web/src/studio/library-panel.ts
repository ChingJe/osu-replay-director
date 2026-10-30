/**
 * The studio's library, beside the monitor, in three tabs:
 * - **Presets**: the built-in presets and the user's style profiles, each a whole look in one
 *   click (see `presets-tab.ts`).
 * - **Elements**: elements of the user's own (text, a picture, a video, a channel logo), and the
 *   built-in elements the video does not show (hidden, or left out by a preset), to add.
 * - **Layers**: every element, top first, grouped by kind: shown or hidden, locked or not,
 *   renamed in place (double-click), and dragged up or down to change the order.
 */

import { BUILTIN_ELEMENTS, ELEMENT_TYPE_INFO, MAX_ADDED_ELEMENTS } from '@ord/core';
import type { ElementType, PlacedElement, VideoScene } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { layerRow } from './layer-row.ts';
import type { LayerDrag } from './layer-row.ts';
import {
  ADDED_TYPES,
  addBuiltin,
  addCustomElement,
  addElementOfType,
  addableBuiltins,
  addableTypes,
  canHide,
  elementName,
  moveInOrder,
  renameElement,
  updateElement,
} from './layout-edit.ts';
import { PresetsTab } from './presets-tab.ts';
import { selectListedElement } from './scene-inspector.ts';
import type { PresetsTabConfig } from './presets-tab.ts';
import type { StudioState } from './studio-state.ts';
import { styleThumb } from './thumbs.ts';

type Tab = 'presets' | 'elements' | 'layers';

const TABS: readonly { readonly value: Tab; readonly label: string }[] = [
  { value: 'presets', label: 'Presets' },
  { value: 'elements', label: 'Elements' },
  { value: 'layers', label: 'Layers' },
];

const GROUPS: readonly { readonly group: string; readonly label: string }[] = [
  { group: 'custom', label: 'Custom' },
  { group: 'info', label: 'Info' },
  { group: 'hud', label: 'HUD' },
  { group: 'gameplay', label: 'Gameplay' },
];

export interface LibraryConfig extends Omit<PresetsTabConfig, 'changed'> {
  readonly state: StudioState;
  /** The scene the monitor shows: elements the user adds go into it. */
  scene(): VideoScene;
  /** The style name of an element, for the layers. */
  styleName(element: Readonly<PlacedElement>): string;
}

export class LibraryPanel {
  readonly element: HTMLElement;
  private readonly config: LibraryConfig;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private tab: Tab = 'layers';
  /** The Presets tab (its content, and what it does). */
  readonly presets: PresetsTab;
  /** The element being dragged in the layers. */
  private readonly drag: LayerDrag = { id: null };

  constructor(config: LibraryConfig) {
    this.config = config;
    this.tabs = el('div', { class: 'studio-panel__head studio-tabs', attrs: { role: 'tablist' } });
    this.body = el('div', { class: 'studio-panel__body', attrs: { 'data-studio': 'library' } });
    this.element = el('section', { class: 'studio-panel studio-lib' }, [this.tabs, this.body]);
    this.presets = new PresetsTab({ ...config, changed: () => this.update() });
    // A style profile's file dropped on the library is imported (with its preview first).
    this.element.addEventListener('dragover', (event) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    });
    this.element.addEventListener('drop', (event) => {
      const file = [...(event.dataTransfer?.files ?? [])].find((entry) =>
        PresetsTab.isProfileFile(entry.name),
      );
      if (file === undefined) return;
      event.preventDefault();
      this.show('presets');
      void this.presets.importDropped(file);
    });
  }

  /** Shows the tab `tab`. */
  show(tab: Tab): void {
    this.tab = tab;
    this.update();
  }

  /** Draws it again for the state as it is (not while a name is being typed). */
  update(): void {
    if (this.body.querySelector('input:focus') !== null) return;
    this.tabs.replaceChildren(
      ...TABS.map(({ value, label }) => {
        const button = el('button', {
          class: 'studio-tab',
          text: label,
          attrs: {
            type: 'button',
            role: 'tab',
            'aria-selected': String(value === this.tab),
            'data-tab': value,
          },
        });
        button.addEventListener('click', () => this.show(value));
        return button;
      }),
    );
    if (this.tab === 'presets') this.body.replaceChildren(...this.presets.render());
    else if (this.tab === 'elements') this.body.replaceChildren(...this.elements());
    else this.body.replaceChildren(...this.layers());
  }

  /** The kinds of element the user adds, each added about the middle of the frame. */
  private customs(): HTMLElement[] {
    const { state } = this.config;
    return ADDED_TYPES.map((type) => {
      const info = ELEMENT_TYPE_INFO[type];
      const button = el(
        'button',
        { class: 'studio-addable', attrs: { type: 'button', 'data-add-custom': type } },
        [
          styleThumb(type, info.defaultStyle),
          el('span', { text: info.name }),
          icon('arrow-up', 'sm'),
        ],
      );
      button.addEventListener('click', () => {
        const added = addCustomElement(state.layout, type, this.config.scene());
        if (added === null) {
          this.config.toast(
            `A video has at most ${MAX_ADDED_ELEMENTS} elements of your own.`,
            'error',
          );
          return;
        }
        state.commit({ layout: added.layout }, `Add ${info.name}`);
        state.selectElement(added.id);
      });
      return button;
    });
  }

  private elements(): HTMLElement[] {
    const { state } = this.config;
    const addable = addableBuiltins(state.layout);
    const rows = BUILTIN_ELEMENTS.filter((builtin) => addable.includes(builtin.id)).map(
      (builtin) => {
        const info = ELEMENT_TYPE_INFO[builtin.type];
        const skin = builtin.styleId.endsWith('.skin');
        const button = el(
          'button',
          { class: 'studio-addable', attrs: { type: 'button', 'data-add': builtin.id } },
          [
            styleThumb(builtin.type as ElementType, builtin.styleId),
            el('span', { text: skin ? `${info.name} (skin)` : info.name }),
            icon('arrow-up', 'sm'),
          ],
        );
        button.addEventListener('click', () => {
          state.commit({ layout: addBuiltin(state.layout, builtin.id) }, `Add ${info.name}`);
          state.selectElement(builtin.id);
        });
        return button;
      },
    );
    for (const type of addableTypes(state.layout)) {
      const info = ELEMENT_TYPE_INFO[type];
      const button = el(
        'button',
        { class: 'studio-addable', attrs: { type: 'button', 'data-add-type': type } },
        [
          styleThumb(type, info.defaultStyle),
          el('span', { text: info.name }),
          icon('arrow-up', 'sm'),
        ],
      );
      button.addEventListener('click', () => {
        const { layout, id } = addElementOfType(state.layout, type);
        state.commit({ layout }, `Add ${info.name}`);
        state.selectElement(id);
      });
      rows.push(button);
    }
    return [
      el('div', { class: 'studio-sec', text: 'Your own' }),
      ...this.customs(),
      el('div', { class: 'studio-sec', text: 'Not in the video' }),
      ...(rows.length > 0
        ? rows
        : [el('p', { class: 'studio-empty', text: 'Every built-in element is in the video.' })]),
    ];
  }

  private layers(): HTMLElement[] {
    const { state } = this.config;
    const elements = state.layout.elements;
    const parts: HTMLElement[] = [];
    for (const { group, label } of GROUPS) {
      const members = elements
        .filter((element) => ELEMENT_TYPE_INFO[element.type].group === group)
        .reverse();
      if (members.length === 0) continue;
      parts.push(el('div', { class: 'studio-sec', text: label }));
      parts.push(...members.map((element) => this.layerRow(element)));
    }
    return parts;
  }

  private layerRow(element: PlacedElement): HTMLElement {
    const { state } = this.config;
    const name = elementName(element);
    return layerRow({
      id: element.id,
      name,
      detail: this.config.styleName(element),
      selected: state.element === element.id,
      visible: element.visible,
      locked: element.locked,
      canHide: canHide(element),
      drag: this.drag,
      select: () => selectListedElement(state, element.id),
      toggle: (kind, label) =>
        state.commit(
          { layout: updateElement(state.layout, element.id, { [kind]: !element[kind] }) },
          `${label} ${name}`,
        ),
      rename: (value) =>
        state.commit({ layout: renameElement(state.layout, element.id, value) }, 'Rename'),
      redraw: () => this.update(),
      drop: (moved) => {
        // Dropped on a row, the moved element takes its place: in front of it when it came from
        // behind (from below in the list, which is top first), else behind it.
        const elements = state.layout.elements;
        const from = elements.findIndex((entry) => entry.id === moved);
        const to = elements.findIndex((entry) => entry.id === element.id);
        const target = elements
          .filter((entry) => entry.id !== moved)
          .findIndex((entry) => entry.id === element.id);
        state.commit(
          { layout: moveInOrder(state.layout, moved, from < to ? target + 1 : target) },
          'Change the order',
        );
      },
    });
  }
}
