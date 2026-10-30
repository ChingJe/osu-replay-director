import type { TextElement, ThumbnailTextStyle } from '@ord/core';
import { el } from '../dom.ts';
import { formRow } from '../studio/options-form.ts';
import { tokenWarning } from './tokens.ts';
import { choice, hint, section, toggle } from './property-controls.ts';
import { fillText } from './render.ts';
import { FONTS, colourRow, editor, fillRows, numberSlider } from './property-editor.ts';
import type { PropertiesConfig } from './property-editor.ts';

export function textSections(config: PropertiesConfig, element: TextElement): HTMLElement[] {
  const edit = editor(config, element);
  const accent = config.accent();
  const { style } = element;
  // Into the style as kept when the change is made, never the one the panel was drawn with.
  const styled = (change: Partial<ThumbnailTextStyle>): Partial<TextElement> => ({
    style: { ...edit.current().style, ...change },
  });
  const area = el('textarea', {
    class: 'studio-textarea',
    attrs: { rows: '2', maxlength: '2000', spellcheck: 'false', 'data-thumb-field': 'text' },
  });
  area.value = element.text;
  area.addEventListener('keydown', (event) => event.stopPropagation());
  area.addEventListener('change', () => edit.set({ text: area.value }, 'Text'));
  const shown = fillText(element.text, config.data());
  const warning = tokenWarning(element.text);
  return [
    section('Text', [
      el('label', { class: 'input input--sm studio-area' }, [area]),
      hint([`Shows: “${shown}”`]),
      ...(warning === null ? [] : [hint([el('span', { class: 'thumb-warn', text: warning })])]),
      hint(
        'Tokens such as {player}, {title}, {acc}, {pp} and {status} are filled in from the data.',
      ),
    ]),
    section('Font', [
      formRow(
        'Family',
        choice({
          name: 'Font family',
          value: style.font,
          options: FONTS,
          commit: (font) => edit.set(styled({ font }), 'Font'),
        }),
      ),
      formRow(
        'Weight',
        choice({
          name: 'Font weight',
          value: String(style.weight) as '400' | '600' | '800' | '900',
          options: [
            ['400', 'Regular'],
            ['600', 'Semi'],
            ['800', 'Bold'],
            ['900', 'Black'],
          ],
          commit: (weight) =>
            edit.set(styled({ weight: Number(weight) as ThumbnailTextStyle['weight'] }), 'Weight'),
        }),
      ),
      numberSlider(edit, 'Size', style.size, { min: 12, max: 240, step: 1, unit: 'px' }, (size) =>
        styled({ size }),
      ),
      formRow(
        'Align',
        choice({
          name: 'Align',
          value: style.align,
          options: [
            ['left', 'Left'],
            ['center', 'Centre'],
            ['right', 'Right'],
          ],
          commit: (align) => edit.set(styled({ align }), 'Align'),
        }),
      ),
      numberSlider(
        edit,
        'Spacing',
        style.tracking,
        { min: 0, max: 24, step: 1, unit: 'px' },
        (tracking) => styled({ tracking }),
      ),
      formRow(
        'Style',
        el('div', { class: 'thumb-switches' }, [
          toggle({
            label: 'Italic',
            name: 'italic',
            on: style.italic,
            commit: (italic) => edit.set(styled({ italic }), 'Italic'),
          }),
          toggle({
            label: 'UPPERCASE',
            name: 'uppercase',
            on: style.uppercase,
            commit: (uppercase) => edit.set(styled({ uppercase }), 'Uppercase'),
          }),
        ]),
      ),
      formRow(
        'Long text',
        toggle({
          label: 'Shrink to fit the width',
          name: 'fit',
          on: style.fit,
          commit: (fit) => edit.set(styled({ fit }), 'Shrink to fit'),
        }),
      ),
      hint('Long song titles shrink instead of wrapping, so the layout survives any replay.'),
    ]),
    section(
      'Fill',
      fillRows(
        edit,
        () => edit.current().style.fill,
        accent,
        false,
        (fill) => styled({ fill }),
      ),
    ),
    section('Outline', [
      numberSlider(
        edit,
        'Width',
        style.outline,
        { min: 0, max: 16, step: 1, unit: 'px' },
        (outline) => styled({ outline }),
      ),
      colourRow(edit, 'Outline colour', style.outlineColour, accent, (outlineColour) =>
        styled({ outlineColour }),
      ),
    ]),
    section('Glow', [
      numberSlider(edit, 'Strength', style.glow, { min: 0, max: 60, step: 1 }, (glow) =>
        styled({ glow }),
      ),
      colourRow(edit, 'Glow colour', style.glowColour, accent, (glowColour) =>
        styled({ glowColour }),
      ),
    ]),
    section(
      'Drop shadow',
      [
        colourRow(
          edit,
          'Shadow colour',
          style.shadowColour,
          accent,
          (shadowColour) => styled({ shadowColour }),
          false,
        ),
        numberSlider(
          edit,
          'Opacity',
          style.shadowAlpha,
          { min: 0, max: 1, step: 0.05, percent: true },
          (shadowAlpha) => styled({ shadowAlpha }),
        ),
        numberSlider(
          edit,
          'Distance',
          style.shadowDistance,
          { min: 0, max: 30, step: 1, unit: 'px' },
          (shadowDistance) => styled({ shadowDistance }),
        ),
        numberSlider(
          edit,
          'Blur',
          style.shadowBlur,
          { min: 0, max: 50, step: 1, unit: 'px' },
          (shadowBlur) => styled({ shadowBlur }),
        ),
      ],
      {
        on: style.shadow,
        name: 'shadow',
        change: (shadow) => edit.set(styled({ shadow }), 'Shadow'),
      },
    ),
    section(
      'Background plate',
      [
        colourRow(edit, 'Plate colour', style.plateColour, accent, (plateColour) =>
          styled({ plateColour }),
        ),
        numberSlider(
          edit,
          'Opacity',
          style.plateAlpha,
          { min: 0, max: 1, step: 0.05, percent: true },
          (plateAlpha) => styled({ plateAlpha }),
        ),
        numberSlider(
          edit,
          'Radius',
          style.plateRadius,
          { min: 0, max: 60, step: 1, unit: 'px' },
          (plateRadius) => styled({ plateRadius }),
        ),
        numberSlider(
          edit,
          'Padding',
          style.platePadding,
          { min: 0, max: 50, step: 1, unit: 'px' },
          (platePadding) => styled({ platePadding }),
        ),
      ],
      { on: style.plate, name: 'plate', change: (plate) => edit.set(styled({ plate }), 'Plate') },
    ),
  ];
}
