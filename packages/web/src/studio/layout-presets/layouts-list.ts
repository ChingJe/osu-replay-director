import { BUILTIN_LAYOUT_PRESETS, BUILTIN_TWO_PLAYS_PRESETS, kindOfLayoutPreset } from '@ord/core';
import { sameKind } from '@ord/core/edit';
import type { VideoKind } from '@ord/core/edit';
import type { LayoutPreset, NewerLayoutPreset, StoredLayoutPreset } from '@ord/core';
import { el } from '../../dom.ts';
import { layoutPresetKey } from '../../layout-presets/layout-preset-library.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { selectedLayoutPreset } from '../../prefs/prefs-store.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { bin } from '../library/bin.ts';
import type { BinState } from '../library/bin.ts';
import { newerPresetRows } from './newer-presets.ts';
import { startMark } from './start-mark.ts';
import { layoutThumb } from './thumbs.ts';

export interface LayoutListSource {
  readonly presets: readonly StoredLayoutPreset[];
  /** Those that cannot be read here. Their shape is not known. */
  readonly newer: readonly NewerLayoutPreset[];
  /** Why they could not be read; null when they were. */
  readonly problem: string | null;
  readonly bins: BinState;
  readonly kind: VideoKind;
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
  readonly preset: Pick<LayoutPreset, 'shape' | 'plays'> & {
    parts: Pick<LayoutPreset['parts'], 'tracks'>;
  };
  readonly description?: string;
  readonly tip?: string;
  readonly apply: () => void;
  readonly menu?: HTMLElement;
}

function rowOf({ current, kind: { shape } }: LayoutListSource, row: Row): HTMLElement {
  const isCurrent = row.id === current?.id;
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
      layoutThumb(row.preset.parts.tracks, shape),
      el('span', { class: 'studio-layout-preset__text' }, [
        el('span', { class: 'studio-layout-preset__name' }, [
          row.name,
          isCurrent && current?.modified === true
            ? el('span', { class: 'studio-modified-badge', text: 'Modified' })
            : null,
          row.id === selectedLayoutPreset(shape)?.id ? startMark(shape) : null,
        ]),
        row.description === undefined
          ? null
          : el('span', { class: 'studio-layout-preset__desc', text: row.description }),
      ]),
    ],
  );
  button.addEventListener('click', row.apply);
  if (row.menu === undefined) return button;
  return el('div', { class: 'studio-layout-preset-row' }, [button, row.menu]);
}

function builtinRows(source: LayoutListSource): HTMLElement[] {
  return [...BUILTIN_LAYOUT_PRESETS, ...BUILTIN_TWO_PLAYS_PRESETS]
    .filter((preset) => sameKind(kindOfLayoutPreset(preset), source.kind))
    .map((preset) =>
      rowOf(source, {
        id: preset.id,
        name: preset.name,
        preset,
        ...(preset.description === '' ? {} : { tip: preset.description }),
        apply: () => source.applyBuiltin(preset.id, preset.name),
      }),
    );
}

function ownRows(source: LayoutListSource): HTMLElement[] {
  return source.presets
    .filter((stored) => sameKind(kindOfLayoutPreset(stored.layoutPreset), source.kind))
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
  const { bins } = source;
  const builtins = builtinRows(source);
  const mine = [...ownRows(source), ...newerPresetRows(source.newer)];
  return [
    ...bin(bins, { id: 'layouts-builtin', title: 'Built-in', count: builtins.length }, builtins),
    ...bin(bins, { id: 'layouts-mine', title: 'Mine', count: mine.length }, [
      ...mine,
      ...endOf(source, mine.length === 0),
    ]),
  ];
}
