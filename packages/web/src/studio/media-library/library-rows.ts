/**
 * The rows of the media library window: the header (a tri-state box that selects all, the sortable
 * column titles) and one row for each file (a box, a thumbnail, the cells). Drawn from the model
 * (`library-model.ts`, `library-cells.ts`); the window owns the selection and the events.
 */

import { el } from '../../dom.ts';
import { formatBytes } from '../../text-format.ts';
import { assetThumbnail } from '../../ui/asset-chooser.ts';
import { icon } from '../../ui/icons.ts';
import type { ImportJob } from '../media/import/import-jobs.ts';
import { lengthText, sizeCell, splitName, usedByCell } from './library-cells.ts';
import type { LibraryFile, LibrarySortKey } from './library-model.ts';

const COLUMNS: readonly { key: LibrarySortKey | null; label: string; right?: boolean }[] = [
  { key: null, label: '' },
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type' },
  { key: null, label: 'Length', right: true },
  { key: 'size', label: 'Size', right: true },
  { key: null, label: 'Storage' },
  { key: null, label: 'Used by' },
  { key: 'last', label: 'Last used' },
];

const KIND_LABEL = { video: 'Video', picture: 'Picture', sound: 'Sound' } as const;

const STORAGE_TIP = {
  linked: 'Linked: the library points to the original file. No disk space is used.',
  copied: 'Copied: a private copy in the library.',
  converted: 'Converted: made from another format on import',
} as const;

/** `2026-11-15`, in this computer's time. */
function dayOf(ms: number): string {
  const date = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** What a linked file's storage cell says while it is copied into the library. */
export function copyText(ratio: number | null): string {
  return `Copying${ratio === null ? '…' : ` ${Math.round(ratio * 100)}%`}`;
}

/** A box of the list: the window reads its clicks, and draws its state from the selection. */
function box(mark: string, label: string): HTMLInputElement {
  return el('input', { attrs: { type: 'checkbox', 'aria-label': label, [mark]: '' } });
}

/** The header row: the box that selects all the rows shown, and the column titles. */
export function headRow(sort: { key: LibrarySortKey; direction: 1 | -1 }): HTMLElement {
  return el('div', { class: 'library__row library__head', attrs: { role: 'row' } }, [
    el('div', { class: 'library__cell library__check', attrs: { role: 'columnheader' } }, [
      box('data-library-all', 'Select all files shown'),
    ]),
    ...COLUMNS.map((column) => {
      const sorted = column.key !== null && sort.key === column.key;
      return el(
        'div',
        {
          class: `library__cell${column.right === true ? ' library__cell--right' : ''}${column.key === null ? '' : ' library__sort'}`,
          attrs: {
            role: 'columnheader',
            ...(column.key === null
              ? {}
              : {
                  'data-library-sort': column.key,
                  'aria-sort': sorted
                    ? sort.direction === 1
                      ? 'ascending'
                      : 'descending'
                    : 'none',
                }),
          },
        },
        [
          column.label,
          sorted ? icon(sort.direction === 1 ? 'chevron-up' : 'chevron-down', 'sm') : null,
        ],
      );
    }),
  ]);
}

/** The name cell: its end always shows, and the tip has the whole name (and where the original is). */
function nameCell(file: LibraryFile): HTMLElement {
  const { head, tail } = splitName(file.name);
  const tip = [file.name, file.path].filter((part) => part !== null).join('\n');
  return el(
    'div',
    {
      class: 'library__cell library__name',
      attrs: tail === '' && file.path === null ? {} : { 'data-tip': tip },
    },
    [
      el('span', { class: 'library__name-head', text: head }),
      tail === '' ? null : el('span', { class: 'library__name-tail', text: tail }),
    ],
  );
}

/** What the window tells a row of: it is selected, a copy of it is running, and what to do for Relink. */
export interface RowContext {
  readonly selected: boolean;
  /** The job copying this linked file into the library, if one runs. */
  readonly copying: ImportJob | undefined;
  /** Now, ms since the epoch (for how long a kept file stays). */
  readonly now: number;
  relink(file: LibraryFile): void;
}

/** The storage cell: how the library holds the file, a copy under way, or Offline with Relink. */
function storageCell(file: LibraryFile, context: RowContext): HTMLElement {
  const parts: HTMLElement[] = [];
  if (context.copying !== undefined) {
    parts.push(
      el('span', {
        class: 'library__progress',
        text: copyText(context.copying.ratio),
        attrs: { 'data-library-progress': file.key },
      }),
    );
  } else if (file.offline) {
    const button = el('button', {
      class: 'btn btn--sm',
      text: 'Relink…',
      attrs: {
        type: 'button',
        'data-library-relink': file.key,
        'data-tip': 'Point the link to the file’s new place',
      },
    });
    button.addEventListener('click', () => context.relink(file));
    parts.push(
      el('span', {
        class: 'library__badge library__badge--offline',
        text: 'Offline',
        attrs: {
          'data-tip': `Offline: the original is missing${file.path === null ? '' : ` at ${file.path}`}`,
        },
      }),
      button,
    );
  } else {
    parts.push(
      el('span', {
        class: 'library__badge',
        text: file.storage,
        attrs: {
          'data-tip':
            STORAGE_TIP[file.storage] +
            (file.convertedFrom === null ? '' : ` (${file.convertedFrom})`) +
            (file.storage === 'linked' && file.copied ? ' The library also holds a copy.' : ''),
        },
      }),
    );
  }
  return el('div', { class: 'library__cell library__storage' }, parts);
}

/** The Used by cell, which `refreshUsedBy` brings up to date as the minutes of a kept file pass. */
export function usedByElement(file: LibraryFile, problem: boolean, now: number): HTMLElement {
  const cell = usedByCell(file, now);
  return el('div', {
    class: `library__cell${cell.muted || problem ? ' library__muted' : ''}`,
    text: problem ? '—' : cell.text,
    attrs: {
      'data-library-used': file.key,
      ...(cell.tip === null || problem ? {} : { 'data-tip': cell.tip }),
    },
  });
}

/** One file's row. */
export function fileRow(
  file: LibraryFile,
  context: RowContext,
  usageProblem: boolean,
): HTMLElement {
  const thumb = el('div', { class: 'library__thumb', attrs: { 'aria-hidden': 'true' } });
  if (file.offline) thumb.classList.add('library__thumb--offline');
  thumb.append(file.offline ? icon('film', 'sm') : assetThumbnail(file.key));
  const size = sizeCell(file);
  const check = box('data-library-check', `Select ${file.name}`);
  check.checked = context.selected;
  return el(
    'div',
    {
      class: `library__row library__file${context.selected ? ' is-selected' : ''}`,
      attrs: {
        role: 'row',
        'aria-selected': String(context.selected),
        'data-library-file': file.key,
        'data-storage': file.storage,
        'data-offline': String(file.offline),
      },
    },
    [
      el('div', { class: 'library__cell library__check' }, [check]),
      el('div', { class: 'library__cell library__cell--thumb' }, [thumb]),
      nameCell(file),
      el('div', { class: 'library__cell library__muted', text: KIND_LABEL[file.kind] }),
      el('div', {
        class: 'library__cell library__cell--right library__num',
        text: lengthText(file),
        attrs: { 'data-library-length': '' },
      }),
      el('div', {
        class: `library__cell library__cell--right library__num${size.tip === null ? '' : ' library__muted'}`,
        text: size.text,
        attrs: {
          'data-library-size': '',
          ...(size.tip === null ? {} : { 'data-tip': `${size.tip}` }),
        },
      }),
      storageCell(file, context),
      usedByElement(file, usageProblem, context.now),
      el('div', {
        class: 'library__cell library__num library__muted',
        text: file.lastUsedMs > 0 ? dayOf(file.lastUsedMs) : '—',
      }),
    ],
  );
}

/** "3 selected (1.2 GB)": the file sizes of the selected rows, for the footer. */
export function selectedSize(files: readonly LibraryFile[]): string {
  return formatBytes(files.reduce((sum, file) => sum + file.bytes, 0));
}
