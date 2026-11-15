/**
 * The property panel's rows for the look of an element of the layout: the thumbnails of the
 * styles of its type and the form of the style's options. Shared by the panel of an element
 * (selected on the monitor) and that of a clip of the element (selected on the timeline). Every
 * change is one step of the studio's history.
 */

import type { OptionSpec, PlacedElement } from '@ord/core';
import { el } from '../../dom.ts';
import { boxOnStyleChange, drawnStylesOf } from '../../render/hud/hud-styles.ts';
import { elementName, setOption, setStyle } from '../../project/layout-edit.ts';
import { commitVideoLoop } from '../../project/loop-link.ts';
import { optionRows } from '../../ui/options-form.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { styleThumb } from '../thumbs.ts';
import { section } from './parts.ts';

/** Changes the layout with `change` as one step called `label` (nothing when it comes to the same). */
export function editLayout(
  state: StudioState,
  label: string,
  change: (layout: StudioState['layout']) => StudioState['layout'],
): void {
  const layout = change(state.layout);
  // A field committed twice with the same text (as it is left, and drawn over) is one step.
  if (JSON.stringify(layout) === JSON.stringify(state.layout)) return;
  state.commit({ layout }, label);
}

/**
 * The style picker and the style's options of `element`. `skipFiles` leaves out the options that
 * choose a file (a clip's panel has its own row for replacing it).
 */
export function styleRows(
  state: StudioState,
  element: PlacedElement,
  files: FileChooser,
  skipFiles = false,
): HTMLElement[] {
  const name = elementName(element);
  const styles = drawnStylesOf(element.type);
  const style = styles.find((entry) => entry.id === element.styleId);
  const parts: HTMLElement[] = [];
  if (styles.length > 0) {
    parts.push(section('Style'));
    parts.push(
      el(
        'div',
        { class: 'studio-styles', attrs: { 'data-studio': 'styles' } },
        styles.map((entry) => {
          const button = el(
            'button',
            {
              class: 'studio-style',
              attrs: {
                type: 'button',
                'aria-pressed': String(entry.id === element.styleId),
                'data-style': entry.id,
              },
            },
            [styleThumb(element.type, entry.id), el('span', { text: entry.name })],
          );
          button.addEventListener('click', () => {
            if (entry.id === element.styleId) return;
            const box = boxOnStyleChange(element.styleId, entry.id);
            editLayout(state, `Style of ${name}`, (layout) =>
              setStyle(layout, element.id, entry.id, box),
            );
          });
          return button;
        }),
      ),
    );
  }
  const schema: readonly OptionSpec[] =
    style === undefined
      ? []
      : skipFiles
        ? style.options.filter((spec) => spec.kind !== 'asset')
        : style.options;
  if (style !== undefined && schema.length > 0) {
    parts.push(section(`${style.name} options`));
    parts.push(
      ...optionRows(
        schema,
        element.options,
        (key, value) => {
          // A video's Loop and the Loop of its linked sound are one setting.
          if (element.type === 'video' && key === 'loop' && typeof value === 'boolean') {
            commitVideoLoop(state, element.id, value);
            return;
          }
          editLayout(state, `Option of ${name}`, (layout) =>
            setOption(layout, element.id, key, value),
          );
        },
        files,
      ),
    );
  }
  return parts;
}
