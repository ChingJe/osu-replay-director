/**
 * The dialog that saves the look as a new layout preset: only its name (the whole time line is
 * saved; delete a track or turn its eye off first to leave it out). A name a layout preset of the
 * user's already has turns the button into Replace. What the file will hold is a line below the
 * name, and "Choose parts…" can leave out whole parts.
 */

import type { LayoutPreset, LayoutPresetPart } from '@ord/core';
import { el } from '../dom.ts';
import { notPackedText } from '../assets/pack-model.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { formatBytes } from '../text-format.ts';
import { partsBlock } from './layout-preset-dialogs.ts';

/** What saving some parts would do, for the lines below the name. */
export interface SavePreview {
  /** Why it cannot be saved; null when it can. */
  problem: string | null;
  /** How many tracks and clips the file holds. */
  tracks: number;
  clips: number;
  files: { name: string; bytes: number; packed: boolean }[];
  shortened: string | null;
}

export interface SaveDialogInput {
  /** Every part the look gives, as a layout preset, for the "Choose parts…" rows. */
  draft: LayoutPreset;
  /** Whether a layout preset of the user's has this name (saving then replaces it). */
  replaces(name: string): boolean;
  /** Why nothing can be saved under this name; null when it can. */
  refusal(name: string): string | null;
  /** Works out what saving `parts` would do (asked at every change). */
  preview(parts: readonly LayoutPresetPart[]): SavePreview;
}

export interface SaveChoice {
  name: string;
  parts: LayoutPresetPart[];
}

/** The line that says what the file will hold. */
function summaryLine(preview: Readonly<SavePreview>): string {
  const packed = preview.files.filter((file) => file.packed);
  const bytes = packed.reduce((sum, file) => sum + file.bytes, 0);
  const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  const files =
    preview.files.length === 0
      ? ''
      : ` · ${plural(packed.length, 'file')} packed (${formatBytes(bytes)})`;
  return `${plural(preview.tracks, 'track')} · ${plural(preview.clips, 'clip')}${files}`;
}

/** Asks for the name (and the parts, when the user opens them); resolves to it, or null when the dialog was closed. */
export function askSaveLayoutPreset(input: SaveDialogInput): Promise<SaveChoice | null> {
  return new Promise((resolve) => {
    let result: SaveChoice | null = null;
    const dialog = openDialog({
      title: 'Save as layout preset',
      name: 'layout-preset-save',
      size: 'md',
      onClose: () => resolve(result),
    });
    const name = el('input', {
      attrs: {
        type: 'text',
        value: '',
        maxlength: '80',
        placeholder: 'Name of the layout preset',
        'aria-label': 'Layout preset name',
        'data-field': 'layout-preset-name',
      },
    });
    const exists = el('div', {
      class: 'layout-preset-note layout-preset-note--warn',
      attrs: { 'data-save-note': 'replace', hidden: '' },
    });
    const refused = el('div', {
      class: 'layout-preset-note layout-preset-note--warn',
      attrs: { 'data-save-note': 'refused', hidden: '' },
    });
    const summary = el('div', { class: 'faint save-summary', attrs: { 'data-save-summary': '' } });
    const notes = el('div', { class: 'save-notes', attrs: { 'data-save-notes': '' } });
    const block = partsBlock(input.draft);
    const go = el('button', {
      class: 'btn btn--primary',
      text: 'Save',
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', () => dialog.close());

    const redraw = (): void => {
      const preview = input.preview(block.chosen());
      const replaces = input.replaces(name.value);
      const refusal = input.refusal(name.value);
      go.textContent = replaces ? 'Replace' : 'Save';
      refused.hidden = refusal === null;
      refused.replaceChildren(icon('triangle-alert', 'sm'), el('span', { text: refusal ?? '' }));
      exists.hidden = !replaces;
      exists.replaceChildren(
        icon('triangle-alert', 'sm'),
        el('span', { text: `“${name.value.trim()}” exists. Saving replaces it.` }),
      );
      summary.textContent = preview.problem === null ? summaryLine(preview) : '';
      const lines: HTMLElement[] = [];
      if (preview.problem !== null) {
        lines.push(
          el(
            'div',
            {
              class: 'layout-preset-note layout-preset-note--warn',
              attrs: { 'data-save-note': 'problem' },
            },
            [icon('triangle-alert', 'sm'), el('span', { text: preview.problem })],
          ),
        );
      }
      if (preview.shortened !== null) {
        lines.push(
          el('div', { class: 'layout-preset-note', attrs: { 'data-save-note': 'shortened' } }, [
            icon('info', 'sm'),
            el('span', { text: preview.shortened }),
          ]),
        );
      }
      const named = preview.files.filter((file) => !file.packed);
      if (named.length > 0) {
        lines.push(
          el(
            'div',
            {
              class: 'layout-preset-note layout-preset-note--warn',
              attrs: { 'data-save-note': 'named' },
            },
            [
              icon('triangle-alert', 'sm'),
              el('span', {
                text: `${notPackedText(named.map((file) => file.name)) ?? ''} Files over 300 MB, past 1 GB in all, or linked are only referred to: Replace file… points them to a file.`,
              }),
            ],
          ),
        );
      }
      notes.replaceChildren(...lines);
      go.disabled =
        preview.problem !== null ||
        refusal !== null ||
        name.value.trim() === '' ||
        block.chosen().length === 0;
    };
    name.addEventListener('input', redraw);
    block.onChange(redraw);
    name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !go.disabled) go.click();
    });
    go.addEventListener('click', () => {
      const chosen = name.value.trim();
      if (chosen === '') return;
      result = { name: chosen, parts: block.chosen() };
      dialog.close();
    });
    dialog.body.append(
      el('label', { class: 'input' }, [name]),
      exists,
      refused,
      summary,
      block.element,
      notes,
    );
    dialog.footer.append(cancel, go);
    redraw();
    name.focus();
  });
}
