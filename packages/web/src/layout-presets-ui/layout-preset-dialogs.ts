/**
 * The dialogs of layout presets: a name (to save or rename one), the export of an `.ordlayout`
 * file with the parts to include, and the confirmation of a delete.
 */

import { holdsOnlyLegacyTheme, LAYOUT_PRESET_LIMITS, LAYOUT_PRESET_PARTS } from '@ord/core';
import type { LayoutPreset, LayoutPresetPart, StoredLayoutPreset } from '@ord/core';
import { el } from '../dom.ts';
import { confirmDialog } from '../ui/confirm-dialog.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { PART_TITLES, partSummary } from './part-summaries.ts';

function button(
  content: (Node | string)[],
  className: string,
  action: string,
  onClick: () => void,
): HTMLButtonElement {
  const element = el(
    'button',
    { class: className, attrs: { type: 'button', 'data-action': action } },
    content,
  );
  element.addEventListener('click', onClick);
  return element;
}

/** Asks for a layout preset's name; resolves to it (trimmed), or null when the dialog was closed. */
export function askLayoutPresetName(options: {
  title: string;
  value: string;
  action: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const dialog = openDialog({
      title: options.title,
      name: 'layout-preset-name',
      size: 'sm',
      onClose: () => resolve(result),
    });
    const input = el('input', {
      attrs: {
        type: 'text',
        maxlength: String(LAYOUT_PRESET_LIMITS.name),
        value: options.value,
        'aria-label': 'Layout preset name',
        'data-field': 'layout-preset-name',
      },
    });
    const ok = button([options.action], 'btn btn--primary', 'confirm', () => {
      const name = input.value.trim();
      if (name === '') return;
      result = name;
      dialog.close();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') ok.click();
    });
    dialog.body.append(el('label', { class: 'input' }, [input]));
    dialog.footer.append(
      button(['Cancel'], 'btn', 'cancel', () => dialog.close()),
      ok,
    );
    input.focus();
    input.select();
  });
}

/** Asks before a layout preset is deleted; resolves to whether it was confirmed. */
export function confirmLayoutPresetDelete(name: string): Promise<boolean> {
  return confirmDialog({
    title: 'Delete this layout preset?',
    name: 'confirm-delete',
    body: [
      el('p', {
        text: `“${name}” will no longer be listed. Videos made with it stay as they are.`,
      }),
      el('p', { class: 'faint', text: 'It goes to the system’s trash, where it can be restored.' }),
    ],
    confirmLabel: [icon('trash-2'), 'Delete'],
  });
}

/**
 * What a file of version 1 says of the colours it holds besides its parts: copied into the clips
 * of the project when the parts that carry colours are applied, or at once for a file of nothing
 * else.
 */
export function legacyThemeNote(onlyTheme: boolean): string {
  const made =
    'This file was made by an older version. It also holds the colours of its widgets and cards; they are copied into the clips of your project, once, when ';
  return onlyTheme
    ? `${made}it is applied.`
    : `${made}any of ${PART_TITLES.tracks}, ${PART_TITLES.scenes} or ${PART_TITLES.thumb} is applied.`;
}

/** A part's row: a checkbox, its title and what the layout preset has in it. */
export function partRow(
  part: LayoutPresetPart,
  summary: string,
  checked: boolean,
  extra: HTMLElement[] = [],
): { row: HTMLElement; box: HTMLInputElement } {
  const box = el('input', {
    attrs: { type: 'checkbox', 'data-part': part, ...(checked ? { checked: '' } : {}) },
  });
  const row = el('label', { class: 'layout-preset-part', attrs: { 'data-part-row': part } }, [
    box,
    el('span', { class: 'layout-preset-part__text' }, [
      el('b', { text: PART_TITLES[part] }),
      el('small', { text: summary }),
      ...extra,
    ]),
  ]);
  const sync = (): void => {
    row.classList.toggle('is-off', !box.checked);
  };
  box.addEventListener('change', sync);
  sync();
  return { row, box };
}

/** The "Choose parts…" block of a dialog: the parts of a layout preset, folded away until asked for. */
export interface PartsBlock {
  element: HTMLElement;
  /** The parts ticked, in the order of the parts. */
  chosen(): LayoutPresetPart[];
  /** Whether every part the layout preset has is ticked. */
  all(): boolean;
  /**
   * Whether the layout preset holds nothing but the theme a version 1 file leaves behind: it is no
   * part to tick, so such a file can be used with no part ticked.
   */
  readonly onlyTheme: boolean;
  /** Calls `run` whenever a tick changes. */
  onChange(run: () => void): void;
}

/**
 * The parts `layoutPreset` has as ticks (all ticked) in a block that is folded until the user
 * opens it, with how many are ticked beside its title. `notes` adds a line under a part.
 */
export function partsBlock(
  layoutPreset: Readonly<LayoutPreset>,
  notes: Partial<Record<LayoutPresetPart, string>> = {},
): PartsBlock {
  const rows = LAYOUT_PRESET_PARTS.filter((part) => Object.hasOwn(layoutPreset.parts, part)).map(
    (part) =>
      partRow(
        part,
        partSummary(layoutPreset, part),
        true,
        notes[part] === undefined ? [] : [el('small', { class: 'faint', text: notes[part] })],
      ),
  );
  const onlyTheme = holdsOnlyLegacyTheme(layoutPreset.parts);
  const count = el('span', { class: 'faint layout-preset-parts-block__count' });
  const element = el(
    'details',
    { class: 'layout-preset-parts-block', attrs: { 'data-parts-block': '' } },
    [
      el('summary', {}, [icon('chevron-right', 'sm'), 'Choose parts…', count]),
      el(
        'div',
        { class: 'layout-preset-parts' },
        rows.map((entry) => entry.row),
      ),
      ...(layoutPreset.parts.theme !== undefined
        ? [el('p', { class: 'faint', text: legacyThemeNote(onlyTheme) })]
        : []),
    ],
  );
  const chosen = (): LayoutPresetPart[] =>
    rows
      .filter((entry) => entry.box.checked)
      .map((entry) => entry.box.dataset.part as LayoutPresetPart);
  const all = (): boolean => rows.every((entry) => entry.box.checked);
  const listeners: (() => void)[] = [];
  const sync = (): void => {
    count.textContent = all() ? 'All' : `${chosen().length} of ${rows.length}`;
  };
  for (const entry of rows) {
    entry.box.addEventListener('change', () => {
      sync();
      for (const run of listeners) run();
    });
  }
  sync();
  return { element, chosen, all, onlyTheme, onChange: (run) => listeners.push(run) };
}

/**
 * The application of `stored` to the project: one question (the clips keep their times, their look
 * changes), with the parts to apply folded under "Choose parts…" (all ticked); `run` applies the
 * parts ticked as one step of the project's history, and the dialog closes when it is done.
 */
export function openApplyDialog(
  stored: StoredLayoutPreset,
  run: (parts: LayoutPresetPart[]) => void,
): void {
  const { layoutPreset } = stored;
  const dialog = openDialog({
    title: `Apply “${layoutPreset.manifest.name}”?`,
    name: 'layout-preset-apply',
    size: 'md',
  });
  const block = partsBlock(layoutPreset);
  dialog.body.append(
    el('p', {
      text: 'Your clips keep their times; their look changes. It is one step you can undo.',
    }),
    block.element,
  );
  const go = button(['Apply'], 'btn btn--primary', 'confirm', () => {
    const parts = block.chosen();
    dialog.close();
    run(parts);
  });
  const update = (): void => {
    const n = block.chosen().length;
    go.disabled = n === 0 && !block.onlyTheme;
    go.textContent = block.all() ? 'Apply' : `Apply ${n} part${n === 1 ? '' : 's'}`;
  };
  block.onChange(update);
  update();
  dialog.footer.append(
    button(['Cancel'], 'btn', 'cancel', () => dialog.close()),
    go,
  );
  go.focus();
}

/**
 * The export of `stored` as an `.ordlayout` file: the author to write in it, and the parts it
 * has (all ticked, folded under "Choose parts…"). `save` writes the file (through the save dialog)
 * and resolves to its name, or null when that dialog was cancelled.
 */
export function openExportDialog(
  stored: StoredLayoutPreset,
  save: (parts: LayoutPresetPart[], author: string) => Promise<string | null>,
  done: (fileName: string) => void,
  failed: (error: unknown) => void,
): void {
  const { layoutPreset } = stored;
  const dialog = openDialog({
    title: `Export “${layoutPreset.manifest.name}”`,
    name: 'layout-preset-export',
    size: 'md',
  });
  const block = partsBlock(layoutPreset, {
    skin: 'Only the skin’s name is saved, never its files.',
  });
  const author = el('input', {
    attrs: {
      type: 'text',
      maxlength: String(LAYOUT_PRESET_LIMITS.author),
      value: layoutPreset.manifest.author,
      placeholder: 'Your name or channel (optional)',
      'aria-label': 'Author',
      'data-field': 'layout-preset-author',
    },
  });
  dialog.body.append(
    el('label', { class: 'layout-preset-field' }, [
      el('span', { text: 'Author' }),
      el('span', { class: 'input' }, [author]),
    ]),
    block.element,
  );
  const go = button([icon('download'), 'Save .ordlayout…'], 'btn btn--primary', 'confirm', () => {
    go.disabled = true;
    save(block.chosen(), author.value).then(
      (fileName) => {
        go.disabled = false;
        if (fileName === null) return;
        dialog.close();
        done(fileName);
      },
      (error: unknown) => {
        go.disabled = false;
        failed(error);
      },
    );
  });
  const update = (): void => {
    go.disabled = block.chosen().length === 0 && !block.onlyTheme;
  };
  block.onChange(update);
  update();
  dialog.footer.append(
    button(['Cancel'], 'btn', 'cancel', () => dialog.close()),
    go,
  );
  go.focus();
}
