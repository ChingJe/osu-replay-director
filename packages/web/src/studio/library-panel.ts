/**
 * The studio's library, beside the monitor, in three tabs:
 * - **Presets**: the built-in presets and the user's, each a whole look in one click; the one
 *   applied is marked, with "edited" once the look is changed; the look can be saved as a preset
 *   of the user's. (Style profile files come later; their entry is shown, off.)
 * - **Elements**: the built-in elements the video does not show (hidden, or left out by a
 *   preset), to add.
 * - **Layers**: every element, top first, grouped by kind: shown or hidden, locked or not,
 *   renamed in place (double-click), and dragged up or down to change the order.
 */

import { BUILTIN_ELEMENTS, BUILTIN_PRESETS, ELEMENT_TYPE_INFO } from '@ord/core';
import type { ElementType, PlacedElement } from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import {
  addBuiltin,
  addElementOfType,
  addableBuiltins,
  addableTypes,
  canHide,
  elementName,
  moveInOrder,
  renameElement,
  updateElement,
} from './layout-edit.ts';
import { loadUserPresets, presetFallbacks, presetLook, saveUserPreset } from './project.ts';
import type { UserPreset } from './project.ts';
import type { StudioState } from './studio-state.ts';
import { layoutThumb, styleThumb } from './thumbs.ts';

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

export interface LibraryConfig {
  readonly state: StudioState;
  /** The style name of an element, for the layers. */
  styleName(element: Readonly<PlacedElement>): string;
  toast(message: string): void;
}

export class LibraryPanel {
  readonly element: HTMLElement;
  private readonly config: LibraryConfig;
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  private tab: Tab = 'layers';
  private userPresets: readonly UserPreset[] = loadUserPresets();
  /** The element being dragged in the layers; null otherwise. */
  private dragged: string | null = null;

  constructor(config: LibraryConfig) {
    this.config = config;
    this.tabs = el('div', { class: 'studio-panel__head studio-tabs', attrs: { role: 'tablist' } });
    this.body = el('div', { class: 'studio-panel__body', attrs: { 'data-studio': 'library' } });
    this.element = el('section', { class: 'studio-panel studio-lib' }, [this.tabs, this.body]);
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
    if (this.tab === 'presets') this.body.replaceChildren(...this.presets());
    else if (this.tab === 'elements') this.body.replaceChildren(...this.elements());
    else this.body.replaceChildren(...this.layers());
  }

  private presets(): HTMLElement[] {
    const { state } = this.config;
    const { presetId, edited } = state.project;
    const row = (
      id: string,
      name: string,
      description: string,
      thumb: HTMLElement,
    ): HTMLElement => {
      const current = id === presetId;
      const button = el(
        'button',
        {
          class: 'studio-preset',
          attrs: { type: 'button', 'aria-pressed': String(current), 'data-preset': id },
        },
        [
          thumb,
          el('span', { class: 'studio-preset__text' }, [
            el('span', { class: 'studio-preset__name' }, [
              name,
              current && edited ? el('span', { class: 'studio-edited', text: 'edited' }) : null,
            ]),
            el('span', { class: 'studio-preset__desc', text: description }),
          ]),
        ],
      );
      button.addEventListener('click', () => this.apply(id, name));
      return button;
    };
    const builtins = BUILTIN_PRESETS.map((preset) =>
      row(
        preset.id,
        preset.name,
        preset.description,
        layoutThumb(presetLook(preset.id, [])!.layout),
      ),
    );
    const mine = this.userPresets.map((preset) =>
      row(preset.id, preset.name, 'Saved from the studio', layoutThumb(preset.layout)),
    );
    const save = el('button', {
      class: 'btn btn--ghost btn--sm studio-add',
      text: 'Save current as preset…',
      attrs: { type: 'button', 'data-studio': 'save-preset' },
    });
    save.prepend(icon('download', 'sm'));
    save.addEventListener('click', () => this.savePreset());
    const importProfile = el('button', {
      class: 'btn btn--ghost btn--sm studio-add',
      text: 'Import style profile…',
      attrs: { type: 'button', disabled: '', 'data-tip': 'Style profiles come in a later version' },
    });
    importProfile.prepend(icon('upload', 'sm'));
    return [
      el('div', { class: 'studio-sec', text: 'Built-in' }),
      ...builtins,
      el('div', { class: 'studio-sec', text: 'Mine' }),
      ...mine,
      save,
      importProfile,
    ];
  }

  private apply(id: string, name: string): void {
    const look = presetLook(id, this.userPresets);
    if (look === null) return;
    this.config.state.commit({ ...look, presetId: id, edited: false }, `Apply ${name}`);
    // Elements in styles this version does not draw yet are said so, not hidden.
    const fallbacks = presetFallbacks(id);
    this.config.toast(
      fallbacks === 0
        ? `Applied ${name}`
        : `Applied ${name} · ${fallbacks} element${fallbacks === 1 ? '' : 's'} in a style that comes later, shown in the default style for now`,
    );
  }

  private savePreset(): void {
    const input = el('input', {
      attrs: {
        type: 'text',
        maxlength: '80',
        'aria-label': 'Preset name',
        'data-field': 'preset-name',
      },
    });
    const dialog = openDialog({ title: 'Save as preset', name: 'save-preset', size: 'sm' });
    dialog.body.append(el('label', { class: 'input' }, [input]));
    const cancel = el('button', { class: 'btn', text: 'Cancel', attrs: { type: 'button' } });
    const ok = el('button', { class: 'btn btn--primary', text: 'Save', attrs: { type: 'button' } });
    cancel.addEventListener('click', () => dialog.close());
    const save = (): void => {
      const name = input.value.trim();
      if (name === '') return;
      const { layout, theme, scenes } = this.config.state.project;
      const id = saveUserPreset(name, { layout, theme, scenes });
      dialog.close();
      if (id === null) {
        this.config.toast('The preset could not be saved: delete one of yours first.');
        return;
      }
      this.userPresets = loadUserPresets();
      this.config.state.commit({ presetId: id, edited: false }, `Save preset ${name}`);
      this.config.toast(`Saved preset ${name}`);
    };
    ok.addEventListener('click', save);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') save();
    });
    dialog.footer.append(cancel, ok);
    input.focus();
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
    const toggle = (
      kind: 'visible' | 'locked',
      on: boolean,
      iconName: 'eye' | 'eye-off' | 'lock',
      label: string,
      disabled: boolean,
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
            ...(disabled ? { disabled: '' } : {}),
          },
        },
        [icon(iconName, 'sm')],
      );
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        state.commit(
          { layout: updateElement(state.layout, element.id, { [kind]: !element[kind] }) },
          `${label} ${name}`,
        );
      });
      return button;
    };
    const title = el('span', { class: 'studio-layer__name', text: name });
    const row = el(
      'div',
      {
        class: 'studio-layer',
        attrs: {
          draggable: 'true',
          'aria-selected': String(state.element === element.id),
          'data-layer': element.id,
          'data-hidden': String(!element.visible),
        },
      },
      [
        toggle(
          'visible',
          element.visible,
          element.visible ? 'eye' : 'eye-off',
          element.visible ? 'Hide' : 'Show',
          !canHide(element),
        ),
        toggle('locked', element.locked, 'lock', element.locked ? 'Unlock' : 'Lock', false),
        title,
        el('span', { class: 'studio-layer__style', text: this.config.styleName(element) }),
      ],
    );
    row.addEventListener('click', () => {
      state.selectClip(null);
      state.selectElement(element.id);
    });
    title.addEventListener('dblclick', () => this.rename(element, title));
    row.addEventListener('dragstart', (event) => {
      this.dragged = element.id;
      event.dataTransfer?.setData('text/plain', element.id);
    });
    row.addEventListener('dragover', (event) => {
      if (this.dragged !== null && this.dragged !== element.id) event.preventDefault();
    });
    row.addEventListener('drop', (event) => {
      event.preventDefault();
      const moved = this.dragged;
      this.dragged = null;
      if (moved === null || moved === element.id) return;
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
    });
    row.addEventListener('dragend', () => (this.dragged = null));
    return row;
  }

  private rename(element: PlacedElement, title: HTMLElement): void {
    const { state } = this.config;
    const input = el('input', {
      class: 'studio-layer__input',
      attrs: { type: 'text', value: elementName(element), maxlength: '80', 'aria-label': 'Name' },
    });
    let done = false;
    const finish = (save: boolean): void => {
      if (done) return;
      done = true;
      input.blur();
      if (save && input.value.trim() !== elementName(element)) {
        state.commit({ layout: renameElement(state.layout, element.id, input.value) }, 'Rename');
      } else {
        this.update();
      }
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
}
