/**
 * The thumbnail editor's Properties tab for a layer: its name and kind, its actions (reset,
 * duplicate, hide, to front, to back, delete), its box, and the options of its kind: a text's
 * text (with tokens), font, fill, outline, glow, shadow and plate; a badge's status and look; the
 * mods' style; a picture's source and frame; a rectangle's fill and outline. (The style's own
 * options are shown by the style rows, see `thumbnail-workspace.ts`.) Every change is one step of
 * the project's history.
 */

import { STATUS_TEXT, THUMBNAIL_TYPE_NAMES, statusKind } from '@ord/core';
import type {
  BadgeElement,
  BadgeSource,
  ImageElement,
  ModsElement,
  RectElement,
  ThumbnailElement,
} from '@ord/core';
import { el } from '../dom.ts';
import { assetThumbnail } from '../ui/asset-chooser.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import type { DropdownItem } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import { withPicture } from './design-edit.ts';
import { formRow } from '../ui/options-form.ts';
import { choice, hint, number, section, toggle } from './property-controls.ts';
import { badgeColours } from './render-shapes.ts';
import { fillText } from './render.ts';
import { hexColourOf } from './paint.ts';

import { FONTS, colourRow, editor, fillRows, numberSlider } from './property-editor.ts';
import type { Editor, ElementAction, PropertiesConfig } from './property-editor.ts';
import { textSections } from './properties-text.ts';

/** A sample of a badge saying `text`, in its status's colours. */
function statusSample(element: BadgeElement, text: string, accent: string): HTMLElement {
  const [from, , ink] = badgeColours({ ...element, byStatus: true }, text);
  const sample = el('span', { class: 'thumb-status-sample', text: text === '' ? '—' : text });
  sample.style.background = hexColourOf(from!, accent);
  sample.style.color = hexColourOf(ink!, accent);
  return sample;
}

function badgeSections(config: PropertiesConfig, element: BadgeElement): HTMLElement[] {
  const edit = editor(config, element);
  const accent = config.accent();
  const data = config.data();
  const options: [BadgeSource, string, string][] = [
    ['auto', 'Auto from the data', data.status[0] ?? ''],
    ['miss', 'FC / misses', data.misses],
    ['first', '#1 on the map', STATUS_TEXT.first],
    ['topPlay', 'New top play', STATUS_TEXT.topPlay],
    ['custom', 'Custom text', ''],
  ];
  const radios = options.map(([source, label, sample]) => {
    const input = el('input', {
      attrs: {
        type: 'radio',
        name: `badge-source-${element.id}`,
        value: source,
        'data-thumb-badge': source,
        'data-focus-key': `badge:${source}`,
        ...(element.source === source ? { checked: '' } : {}),
      },
    });
    input.addEventListener('change', () => edit.set({ source }, 'Status'));
    return el('label', { class: 'thumb-status' }, [
      input,
      el('span', { text: label }),
      source === 'custom' ? null : statusSample(element, sample, accent),
    ]);
  });
  const rows: HTMLElement[] = [el('div', { class: 'thumb-statuses' }, radios)];
  if (element.source === 'custom') {
    const input = el('input', {
      attrs: {
        type: 'text',
        maxlength: '200',
        value: element.text,
        'data-thumb-field': 'badge-text',
      },
    });
    input.addEventListener('keydown', (event) => event.stopPropagation());
    input.addEventListener('change', () => edit.set({ text: input.value }, 'Badge text'));
    rows.push(el('label', { class: 'input input--sm' }, [input]));
  }
  rows.push(
    hint(
      `Auto says the most notable fact: #1 on the map, then a new top play, then FC or the misses. This play: ${data.status.join(', ') || 'not known'}.`,
    ),
  );
  const look = [
    formRow(
      'Colours',
      choice({
        name: 'Badge colours',
        value: element.byStatus ? 'status' : 'own',
        options: [
          ['status', 'By status'],
          ['own', 'Custom'],
        ],
        commit: (value) => edit.set({ byStatus: value === 'status' }, 'Colours'),
      }),
    ),
  ];
  if (!element.byStatus) {
    look.push(
      colourRow(edit, 'Fill', element.colour, accent, (colourValue) => ({ colour: colourValue })),
      colourRow(edit, 'Text colour', element.textColour, accent, (textColour) => ({ textColour })),
    );
  }
  look.push(
    numberSlider(edit, 'Height', element.h, { min: 20, max: 140, step: 1, unit: 'px' }, (h) => ({
      h,
    })),
    numberSlider(
      edit,
      'Radius',
      element.radius,
      { min: 0, max: 70, step: 1, unit: 'px' },
      (radius) => ({
        radius,
      }),
    ),
    numberSlider(edit, 'Glow', element.glow, { min: 0, max: 50, step: 1 }, (glow) => ({ glow })),
    formRow(
      'Font',
      choice({
        name: 'Badge font',
        value: element.font,
        options: FONTS,
        commit: (font) => edit.set({ font }, 'Font'),
      }),
    ),
  );
  const shown = fillText(
    element.source === 'custom' ? element.text : options.find(([s]) => s === element.source)![2],
    data,
  );
  return [
    section('Status', rows),
    section('Look', [
      ...look,
      ...(element.byStatus && statusKind(shown) === null
        ? [
            hint(
              'This text is not a status: the badge keeps its own colours (set them with Custom).',
            ),
          ]
        : []),
    ]),
  ];
}

function modsSections(config: PropertiesConfig, element: ModsElement): HTMLElement[] {
  const edit = editor(config, element);
  const mods = config.data().mods;
  return [
    section('Mod badges', [
      formRow(
        'Style',
        choice({
          name: 'Mods style',
          value: element.style,
          options: [
            ['filled', 'Filled'],
            ['outline', 'Outline'],
          ],
          commit: (style) => edit.set({ style }, 'Style'),
        }),
      ),
      formRow(
        'Align',
        choice({
          name: 'Mods align',
          value: element.align,
          options: [
            ['left', 'Left'],
            ['center', 'Centre'],
            ['right', 'Right'],
          ],
          commit: (align) => edit.set({ align }, 'Align'),
        }),
      ),
      numberSlider(edit, 'Height', element.h, { min: 20, max: 120, step: 1, unit: 'px' }, (h) => ({
        h,
      })),
      numberSlider(
        edit,
        'Gap',
        element.gap,
        { min: 0, max: 0.8, step: 0.02, percent: true },
        (gap) => ({
          gap,
        }),
      ),
      formRow(
        'No mods',
        toggle({
          label: 'Show “NM”',
          name: 'show-nm',
          on: element.showNM,
          commit: (showNM) => edit.set({ showNM }, 'NM'),
        }),
      ),
      hint(
        `Coloured by kind: easier green, HD yellow, HR red, DT violet, automation blue. From the data: ${mods.join(', ') || 'no mods'}. The badges sit in the box's width as aligned.`,
      ),
    ]),
  ];
}

/** "Choose…" (the project's pictures, or a file) and "Use avatar" for a picture's source. */
function pictureSource(
  config: PropertiesConfig,
  edit: Editor<ImageElement>,
  own: string,
  reset: ImageElement['source'],
): HTMLElement {
  const choose = el(
    'button',
    {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-thumb-pick': '', 'data-focus-key': 'pick' },
    },
    ['Choose…', icon('chevron-down', 'sm')],
  );
  const fromDisk = (): void => {
    choose.disabled = true;
    void config
      .pickPicture()
      .then((picked) => {
        if (picked !== null) edit.set({ source: picked }, 'Picture');
      })
      .finally(() => {
        choose.disabled = false;
      });
  };
  const pictures: DropdownItem[] = config.pictures().map((picture) => ({
    name: picture.sha256,
    label: picture.name,
    icon: null,
    picture: assetThumbnail(picture.sha256),
    run: () => edit.set(withPicture(edit.current(), picture), 'Picture'),
  }));
  if (pictures.length === 0)
    pictures.push({ name: 'none', label: 'None yet', icon: null, disabled: true, run: () => {} });
  pictures[0]!.heading = 'Pictures of this project';
  pictures.at(-1)!.separated = true;
  const disk = {
    name: 'disk',
    label: 'File on disk…',
    icon: 'folder-open',
    run: fromDisk,
  } as const;
  attachDropdown(choose, [...pictures, disk], `picture:${edit.element.id}`);
  const back = el('button', {
    class: 'btn btn--sm btn--ghost',
    text: own,
    attrs: { type: 'button', ...(edit.element.source === reset ? { disabled: '' } : {}) },
  });
  back.addEventListener('click', () => edit.set({ source: reset }, 'Picture'));
  return el('div', { class: 'studio-file__actions' }, [choose, back]);
}

function imageSections(config: PropertiesConfig, element: ImageElement): HTMLElement[] {
  const edit = editor(config, element);
  const accent = config.accent();
  const note =
    element.source === 'avatar'
      ? 'The player’s avatar from the osu! website when the osu! API is set up; otherwise a placeholder with their initials.'
      : `Your own picture (${element.source.name}), kept in the library and packed with the layout preset.`;
  const rows = [
    hint(note),
    formRow('Source', pictureSource(config, edit, 'Use avatar', 'avatar')),
    formRow(
      'Shape',
      choice({
        name: 'Shape',
        value: element.shape,
        options: [
          ['circle', 'Circle'],
          ['rounded', 'Rounded'],
          ['square', 'Square'],
        ],
        commit: (shape) => edit.set({ shape }, 'Shape'),
      }),
    ),
  ];
  if (element.shape === 'rounded') {
    rows.push(
      numberSlider(
        edit,
        'Radius',
        element.radius,
        { min: 0, max: 120, step: 1, unit: 'px' },
        (radius) => ({
          radius,
        }),
      ),
    );
  }
  rows.push(
    numberSlider(
      edit,
      'Border',
      element.border,
      { min: 0, max: 20, step: 1, unit: 'px' },
      (border) => ({
        border,
      }),
    ),
    colourRow(edit, 'Border colour', element.borderColour, accent, (borderColour) => ({
      borderColour,
    })),
    numberSlider(
      edit,
      'Opacity',
      element.alpha,
      { min: 0, max: 1, step: 0.05, percent: true },
      (alpha) => ({
        alpha,
      }),
    ),
  );
  return [section('Image', rows)];
}

function rectSections(config: PropertiesConfig, element: RectElement): HTMLElement[] {
  const edit = editor(config, element);
  const accent = config.accent();
  return [
    section('Fill', [
      ...fillRows(
        edit,
        () => edit.current().fill,
        accent,
        true,
        (fill) => ({ fill }),
      ),
      numberSlider(
        edit,
        'Opacity',
        element.alpha,
        { min: 0, max: 1, step: 0.02, percent: true },
        (alpha) => ({
          alpha,
        }),
      ),
      numberSlider(
        edit,
        'Radius',
        element.radius,
        { min: 0, max: 120, step: 1, unit: 'px' },
        (radius) => ({
          radius,
        }),
      ),
    ]),
    section('Outline', [
      numberSlider(
        edit,
        'Width',
        element.outline,
        { min: 0, max: 16, step: 1, unit: 'px' },
        (outline) => ({
          outline,
        }),
      ),
      colourRow(edit, 'Outline colour', element.outlineColour, accent, (outlineColour) => ({
        outlineColour,
      })),
    ]),
  ];
}

/** The element's place and size (and turn), as numbers. */
function boxSection(config: PropertiesConfig, element: ThumbnailElement): HTMLElement {
  const edit = editor(config, element);
  const autoWidth = element.type === 'badge';
  const autoHeight = element.type === 'text';
  const field = (key: 'x' | 'y' | 'w' | 'h' | 'rotation', prefix: string, disabled = false) =>
    number({
      name: key,
      prefix,
      value: element[key],
      disabled,
      commit: (value) => edit.set({ [key]: value } as Partial<ThumbnailElement>, prefix),
    });
  return el('div', { class: 'thumb-sec thumb-box' }, [
    el('div', { class: 'thumb-xywh' }, [
      field('x', 'X'),
      field('y', 'Y'),
      field('w', 'W', autoWidth),
      field('h', 'H', autoHeight),
      field('rotation', '°'),
    ]),
  ]);
}

/** The tab's content for the layer `config.element()`. */
export function propertiesContent(config: PropertiesConfig): HTMLElement[] {
  const element = config.element();
  // The workspace shows the style's own row when no layer is selected, so this is only reached
  // for a layer; one that has just gone has nothing to show.
  if (element === undefined) return [];
  const action = (label: string, name: ElementAction, danger = false): HTMLButtonElement => {
    const button = el('button', {
      class: danger ? 'btn btn--sm btn--ghost thumb-danger' : 'btn btn--sm',
      text: label,
      attrs: { type: 'button', 'data-thumb-action': name, 'data-focus-key': name },
    });
    button.addEventListener('click', () => config.act(name));
    return button;
  };
  const name = el('input', {
    attrs: {
      type: 'text',
      maxlength: '80',
      value: element.name,
      'aria-label': 'Name',
      'data-thumb-field': 'name',
    },
  });
  name.addEventListener('keydown', (event) => event.stopPropagation());
  name.addEventListener('change', () => {
    const value = name.value.trim();
    if (value !== '' && value !== element.name)
      config.commit(element.id, { name: value }, 'Rename');
  });
  const undrawn = config.undrawn(element.id);
  const head = el('div', { class: 'studio-insp__head thumb-props__head' }, [
    el('span', {
      class: 'studio-insp__kind',
      text: `Layer · ${THUMBNAIL_TYPE_NAMES[element.type]}`,
    }),
    el('label', { class: 'input input--sm thumb-props__name' }, [name]),
    undrawn === null
      ? null
      : el(
          'div',
          {
            class: 'thumb-undrawn-line',
            attrs: {
              'data-thumb': 'undrawn-reason',
              'data-tip': 'Shown only while editing: the exported PNG leaves this badge out.',
            },
          },
          [icon('circle-alert', 'sm'), el('span', { text: undrawn.reason })],
        ),
  ]);
  const actions = el('div', { class: 'thumb-actions' }, [
    action('Reset', 'reset'),
    action('Duplicate', 'duplicate'),
    action('Hide', 'hide'),
    action('To front', 'front'),
    action('To back', 'back'),
    action('Delete', 'delete', true),
  ]);
  const kind = (): HTMLElement[] => {
    switch (element.type) {
      case 'text':
        return textSections(config, element);
      case 'badge':
        return badgeSections(config, element);
      case 'mods':
        return modsSections(config, element);
      case 'image':
        return imageSections(config, element);
      case 'rect':
        return rectSections(config, element);
    }
  };
  return [head, actions, boxSection(config, element), ...kind()];
}
