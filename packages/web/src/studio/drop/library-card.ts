/**
 * The card at the bottom right that points files dropped on the studio, which belong in the
 * library (a replay, a beatmap, a skin, a layout preset, a project), to the library: they are
 * not imported here. "Open in Library" leaves for the library, which imports them.
 */

import type { MediaInspection } from '@ord/core';
import { el } from '../../dom.ts';
import { plural } from '../../text-format.ts';

/** What each kind of file is called in the card. */
const KIND_NAMES: Readonly<Record<NonNullable<MediaInspection['libraryKind']>, string>> = {
  replay: 'replay',
  beatmap: 'beatmap',
  skin: 'skin',
  layoutPreset: 'layout preset',
  project: 'project',
};

/** The kinds of file the library imports from a drop; a layout preset and a project have their own tabs. */
const IMPORTED_BY_LIBRARY: ReadonlySet<MediaInspection['libraryKind']> = new Set([
  'replay',
  'beatmap',
  'skin',
]);

/** The title of the card: "A replay belongs in the Library", "3 files belong in the Library". */
export function libraryCardTitle(files: readonly MediaInspection[]): string {
  if (files.length !== 1) return `${files.length} files belong in the Library`;
  const kind = files[0]!.libraryKind;
  const name = kind === null ? 'file' : KIND_NAMES[kind];
  return `${/^[aeiou]/.test(name) ? 'An' : 'A'} ${name} belongs in the Library`;
}

/** The tokens of the files the library imports. */
export function libraryTokens(files: readonly MediaInspection[]): string[] {
  return files
    .filter((file) => IMPORTED_BY_LIBRARY.has(file.libraryKind) && file.token !== '')
    .map((file) => file.token);
}

let shown: HTMLElement | null = null;

/** Takes the card away (the studio was left). */
export function closeLibraryCard(): void {
  shown?.remove();
  shown = null;
}

/** Shows the card for `files`; `open` leaves for the library with the tokens it imports. One card at a time. */
export function showLibraryCard(
  files: readonly MediaInspection[],
  open: (tokens: string[]) => void,
): void {
  shown?.remove();
  const card = el('div', { class: 'studio-libcard', attrs: { 'data-studio': 'library-card' } });
  const rows =
    files.length > 1
      ? [
          el(
            'ul',
            { class: 'studio-libcard__list' },
            files.map((file) =>
              el('li', {
                text: `${file.name} · ${file.libraryKind === null ? 'file' : KIND_NAMES[file.libraryKind]}`,
              }),
            ),
          ),
        ]
      : [el('p', { class: 'studio-libcard__name', text: files[0]!.name })];
  const dismiss = el('button', {
    class: 'btn btn--sm',
    text: 'Dismiss',
    attrs: { type: 'button', 'data-action': 'dismiss' },
  });
  const openButton = el('button', {
    class: 'btn btn--sm btn--primary',
    text: 'Open in Library',
    attrs: { type: 'button', 'data-action': 'open-library' },
  });
  const close = (): void => {
    card.remove();
    if (shown === card) shown = null;
  };
  dismiss.addEventListener('click', close);
  openButton.addEventListener('click', () => {
    close();
    open(libraryTokens(files));
  });
  const kinds = new Set(files.map((file) => file.libraryKind));
  const note =
    files.length === 1 || kinds.size === 1
      ? 'It is not imported in the studio.'
      : `${plural(files.length, 'file')} are not imported in the studio.`;
  card.append(
    el('b', { text: libraryCardTitle(files) }),
    ...rows,
    el('p', { class: 'studio-libcard__note', text: note }),
    el('div', { class: 'studio-libcard__buttons' }, [dismiss, openButton]),
  );
  document.body.append(card);
  shown = card;
}
