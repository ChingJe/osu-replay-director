/**
 * The thumbnail editor's Properties tab: the selected element's name and kind, its actions
 * (reset, duplicate, hide, to front, to back, delete), its box, and the options of its kind:
 * a text's text (with tokens), font, fill, outline, glow, shadow and plate; a badge's status and
 * look; the mods' style; a picture's source and frame; a rectangle's fill and outline; the
 * background's dim, blur, zoom and vignette. Every change is one step of the project's history.
 */

import { THUMBNAIL_TYPE_NAMES, statusKind } from '@ord/core';
import type {
  BadgeElement,
  BadgeSource,
  BackgroundElement,
  ImageElement,
  ModsElement,
  RectElement,
  ThumbnailElement,
} from '@ord/core';
import { el } from '../dom.ts';
import { formRow } from '../studio/options-form.ts';
import { choice, hint, number, section, toggle } from './property-controls.ts';
import { badgeColours } from './render-shapes.ts';
import { fillText } from './render.ts';
import { colourOf } from './paint.ts';

import { FONTS, colourRow, editor, fillRows, numberSlider } from './property-editor.ts';
import type { Editor, ElementAction, PropertiesConfig } from './property-editor.ts';
import { textSections } from './properties-text.ts';

/** A sample of a badge saying `text`, in its status's colours. */
function statusSample(element: BadgeElement, text: string, accent: string): HTMLElement {
  const [from, , ink] = badgeColours({ ...element, byStatus: true }, text);
  const sample = el('span', { class: 'thumb-status-sample', text: text === '' ? '—' : text });
  sample.style.background = colourOf(from!, accent);
  sample.style.color = colourOf(ink!, accent);
  return sample;
}

function badgeSections(config: PropertiesConfig, element: BadgeElement): HTMLElement[] {
  const edit = editor(config, element);
  const accent = config.accent();
  const data = config.data();
  const options: [BadgeSource, string, string][] = [
    ['auto', 'Auto from the data', data.status[0] ?? ''],
    ['miss', 'FC / misses', data.misses],
    ['first', '#1 on the map', '#1'],
    ['topPlay', 'New top play', 'NEW TOP PLAY'],
    ['custom', 'Custom text', ''],
  ];
  const radios = options.map(([source, label, sample]) => {
    const input = el('input', {
      attrs: {
        type: 'radio',
        name: `badge-source-${element.id}`,
        value: source,
        'data-thumb-badge': source,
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

/** "Choose…" and "Use avatar" (or "Beatmap's") for a picture's source. */
function pictureSource<E extends ImageElement | BackgroundElement>(
  config: PropertiesConfig,
  edit: Editor<E>,
  own: string,
  reset: E['source'],
): HTMLElement {
  const choose = el('button', {
    class: 'btn btn--sm',
    text: 'Choose…',
    attrs: { type: 'button', 'data-thumb-pick': '' },
  });
  choose.addEventListener('click', () => {
    choose.disabled = true;
    void config
      .pickPicture()
      .then((picked) => {
        if (picked !== null) edit.set({ source: picked } as Partial<E>, 'Picture');
      })
      .finally(() => {
        choose.disabled = false;
      });
  });
  const back = el('button', {
    class: 'btn btn--sm btn--ghost',
    text: own,
    attrs: { type: 'button', ...(edit.element.source === reset ? { disabled: '' } : {}) },
  });
  back.addEventListener('click', () => edit.set({ source: reset } as Partial<E>, 'Picture'));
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

function backgroundSections(config: PropertiesConfig, element: BackgroundElement): HTMLElement[] {
  const edit = editor(config, element);
  const note =
    element.source === 'beatmap'
      ? `The background of the beatmap of ${config.sourceLabel()}. Locked in place.`
      : `Your own picture (${element.source.name}). Locked in place.`;
  return [
    section('Background', [
      hint(note),
      formRow('Source', pictureSource(config, edit, 'Beatmap’s', 'beatmap')),
      numberSlider(
        edit,
        'Dim',
        element.dim,
        { min: 0, max: 0.9, step: 0.01, percent: true },
        (dim) => ({ dim }),
      ),
      numberSlider(
        edit,
        'Blur',
        element.blur,
        { min: 0, max: 30, step: 1, unit: 'px' },
        (blur) => ({ blur }),
      ),
      numberSlider(
        edit,
        'Zoom',
        element.zoom,
        { min: 1, max: 1.6, step: 0.01, unit: '×' },
        (zoom) => ({ zoom }),
      ),
      formRow(
        'Vignette',
        toggle({
          label: 'Darker corners',
          name: 'vignette',
          on: element.vignette,
          commit: (vignette) => edit.set({ vignette }, 'Vignette'),
        }),
      ),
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

/** The tab's content for the element `config.element()` (or what to do without one). */
export function propertiesContent(config: PropertiesConfig): HTMLElement[] {
  const element = config.element();
  if (element === undefined) {
    return [
      el('div', { class: 'thumb-empty' }, [
        el('p', { text: 'Select an element on the canvas or in the layers.' }),
        el('ul', {}, [
          el('li', { text: 'Drag to move it, the handles to resize it (Alt: no snapping)' }),
          el('li', { text: 'Double-click a text to edit it in place' }),
          el('li', { text: 'Right-click for reset, order, hide and duplicate' }),
          el('li', { text: 'Ctrl+Z undo · Ctrl+Y redo · Ctrl+D duplicate · Del delete' }),
        ]),
        hint(
          'Text is filled in from the data with tokens such as {player}, {pp} and {acc}: the same style gives every replay its own thumbnail. Chinese, Japanese and Korean text is drawn in the system’s fonts, which differ between computers.',
        ),
      ]),
    ];
  }
  const action = (label: string, name: ElementAction, danger = false): HTMLButtonElement => {
    const button = el('button', {
      class: danger ? 'btn btn--sm btn--ghost thumb-danger' : 'btn btn--sm',
      text: label,
      attrs: { type: 'button', 'data-thumb-action': name },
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
      ...(element.type === 'bg' ? { disabled: '' } : {}),
    },
  });
  name.addEventListener('keydown', (event) => event.stopPropagation());
  name.addEventListener('change', () => {
    const value = name.value.trim();
    if (value !== '' && value !== element.name)
      config.commit(element.id, { name: value }, 'Rename');
  });
  const head = el('div', { class: 'studio-insp__head thumb-props__head' }, [
    el('label', { class: 'input input--sm thumb-props__name' }, [name]),
    el('span', { class: 'studio-insp__kind', text: THUMBNAIL_TYPE_NAMES[element.type] }),
  ]);
  const actions = el(
    'div',
    { class: 'thumb-actions' },
    element.type === 'bg'
      ? [action('Reset', 'reset')]
      : [
          action('Reset', 'reset'),
          action('Duplicate', 'duplicate'),
          action('Hide', 'hide'),
          action('To front', 'front'),
          action('To back', 'back'),
          action('Delete', 'delete', true),
        ],
  );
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
      case 'bg':
        return backgroundSections(config, element);
    }
  };
  return [
    head,
    actions,
    ...(element.type === 'bg' ? [] : [boxSection(config, element)]),
    ...kind(),
  ];
}
