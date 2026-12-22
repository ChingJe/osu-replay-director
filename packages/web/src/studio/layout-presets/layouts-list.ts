/**
 * The layout presets of the Layouts tab. A horizontal project has the built-in ones and then the
 * user's, without those for vertical videos; a vertical one has those for vertical videos and then
 * the horizontal ones, which it can take made smaller, the built-in ones first in both.
 */

import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import type { FrameShape, LayoutPreset, StoredLayoutPreset } from '@ord/core';
import { el } from '../../dom.ts';
import { layoutPresetKey } from '../../layout-presets/layout-preset-library.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { selectedLayoutPreset } from '../../prefs/prefs-store.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { bin } from '../library/bin.ts';
import type { BinState } from '../library/bin.ts';
import { startMark } from './start-mark.ts';
import { layoutThumb } from './thumbs.ts';

export interface LayoutListSource {
  /** The user's layout presets. */
  readonly presets: readonly StoredLayoutPreset[];
  /** Why they could not be read; null when they were. */
  readonly problem: string | null;
  readonly bins: BinState;
  /** The shape of the project. */
  readonly shape: FrameShape;
  /** The layout preset the project was made with. */
  readonly current: { readonly id: string; readonly modified: boolean } | null;
  readonly applyBuiltin: (id: string, name: string) => void;
  readonly apply: (stored: StoredLayoutPreset) => void;
  readonly menu: (stored: StoredLayoutPreset) => HTMLElement;
  readonly save: () => void;
  readonly pickFile: () => void;
}

interface Row {
  readonly id: string;
  readonly name: string;
  readonly preset: Pick<LayoutPreset, 'shape'> & { parts: Pick<LayoutPreset['parts'], 'tracks'> };
  readonly description?: string;
  readonly tip?: string;
  readonly apply: () => void;
  readonly menu?: HTMLElement;
}

function rowOf({ current, shape }: LayoutListSource, row: Row): HTMLElement {
  const isCurrent = row.id === current?.id;
  const presetShape = shapeOfLayoutPreset(row.preset);
  const button = el(
    'button',
    {
      class: 'studio-layout-preset',
      attrs: {
        type: 'button',
        'aria-pressed': String(isCurrent),
        'data-layout-preset': row.id,
        ...(row.tip === undefined ? {} : { 'data-tip': row.tip }),
      },
    },
    [
      layoutThumb(row.preset.parts.tracks, presetShape),
      el('span', { class: 'studio-layout-preset__text' }, [
        el('span', { class: 'studio-layout-preset__name' }, [
          row.name,
          isCurrent && current?.modified === true
            ? el('span', { class: 'studio-modified-badge', text: 'Modified' })
            : null,
          row.id === selectedLayoutPreset()?.id ? startMark() : null,
        ]),
        row.description === undefined
          ? null
          : el('span', { class: 'studio-layout-preset__desc', text: row.description }),
      ]),
      presetShape === shape
        ? null
        : el('span', { class: 'studio-layout-preset__fit', text: 'Shrinks to 56%' }),
    ],
  );
  button.addEventListener('click', row.apply);
  if (row.menu === undefined) return button;
  return el('div', { class: 'studio-layout-preset-row' }, [button, row.menu]);
}

function builtinRows(source: LayoutListSource, shape: FrameShape): HTMLElement[] {
  return BUILTIN_LAYOUT_PRESETS.filter((preset) => shapeOfLayoutPreset(preset) === shape).map(
    (preset) =>
      rowOf(source, {
        id: preset.id,
        name: preset.name,
        preset,
        tip: preset.description,
        apply: () => source.applyBuiltin(preset.id, preset.name),
      }),
  );
}

function ownRows(source: LayoutListSource, shape: FrameShape): HTMLElement[] {
  return source.presets
    .filter((stored) => shapeOfLayoutPreset(stored.layoutPreset) === shape)
    .map((stored) => {
      const { manifest } = stored.layoutPreset;
      const by = manifest.author === '' ? '' : ` · by ${manifest.author}`;
      return rowOf(source, {
        id: layoutPresetKey(stored.id),
        name: manifest.name,
        preset: stored.layoutPreset,
        // Non-breaking hyphens keep the date on one line.
        description: `Saved ${formatReplayDate(stored.modifiedAt).replaceAll('-', '\u2011')}${by}`,
        apply: () => source.apply(stored),
        menu: source.menu(stored),
      });
    });
}

function command(text: string, name: string, image: IconName, run: () => void): HTMLElement {
  const button = el('button', {
    class: 'btn btn--ghost btn--sm studio-add',
    text,
    attrs: { type: 'button', 'data-studio': name },
  });
  button.prepend(icon(image, 'sm'));
  button.addEventListener('click', run);
  return button;
}

/** The rows a section of the user's own ends with: why it is empty, and what makes a layout preset. */
function endOf(source: LayoutListSource, empty: boolean): HTMLElement[] {
  const text =
    source.problem !== null
      ? `Your layout presets cannot be read: ${source.problem}`
      : empty
        ? 'Save the look as a layout preset, or import an .ordlayout file (drop it on this panel).'
        : null;
  return [
    ...(text === null ? [] : [el('p', { class: 'studio-empty', text })]),
    command('Save current as layout preset…', 'save-layout-preset', 'download', source.save),
    command('Import layout preset…', 'import-layout-preset', 'upload', source.pickFile),
  ];
}

export function layoutList(source: LayoutListSource): HTMLElement[] {
  const { bins, shape } = source;
  if (shape === 'horizontal') {
    const builtins = builtinRows(source, shape);
    const mine = ownRows(source, shape);
    return [
      ...bin(bins, { id: 'layouts-builtin', title: 'Built-in', count: builtins.length }, builtins),
      ...bin(bins, { id: 'layouts-mine', title: 'Mine', count: mine.length }, [
        ...mine,
        ...endOf(source, mine.length === 0),
      ]),
    ];
  }
  const vertical = [...builtinRows(source, 'vertical'), ...ownRows(source, 'vertical')];
  const horizontal = [...builtinRows(source, 'horizontal'), ...ownRows(source, 'horizontal')];
  return [
    ...bin(bins, { id: 'layouts-vertical', title: 'Vertical', count: vertical.length }, [
      ...vertical,
      ...endOf(source, vertical.length === 0),
    ]),
    ...bin(
      bins,
      { id: 'layouts-horizontal', title: 'Horizontal', count: horizontal.length },
      horizontal,
    ),
  ];
}

/** The last line of the tab of a horizontal project: how many layout presets it does not list. */
export function elsewhereNote(
  presets: readonly StoredLayoutPreset[],
  shape: FrameShape,
): HTMLElement[] {
  if (shape === 'vertical') return [];
  const all = [...BUILTIN_LAYOUT_PRESETS, ...presets.map(({ layoutPreset }) => layoutPreset)];
  const count = all.filter((preset) => shapeOfLayoutPreset(preset) === 'vertical').length;
  if (count === 0) return [];
  const text = `${count} vertical layout${count === 1 ? ' is' : 's are'} in 9:16 projects`;
  return [el('p', { class: 'studio-empty', text, attrs: { 'data-studio': 'vertical-layouts' } })];
}
