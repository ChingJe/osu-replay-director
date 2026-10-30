/**
 * The thumbnail editor's Data tab: whose data the thumbnail shows (this project's replay, by
 * default; another replay or a beatmap of the library), and for each token whether its value
 * comes from that source or is typed in ("From source" unticked). The values typed are kept
 * with the thumbnail's style; the source belongs to the project.
 */

import { foldName, tokensFor } from '@ord/core';
import type {
  FieldSource,
  TextToken,
  ThumbnailDesign,
  ThumbnailSource,
  TextValues,
} from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { Select } from '../ui/select.ts';
import type { LibraryIndex } from '../library/library-index.ts';
import { difficultyLabel, replayLabel } from './source-data.ts';
import { hint, section } from './property-controls.ts';

export interface DataPanelConfig {
  source(): ThumbnailSource;
  /** What the source is, in words; null while its data is read. */
  sourceLabel(): string | null;
  /** The values as drawn (the source's, with those typed in); null while they are read. */
  values(): TextValues | null;
  fields(): ThumbnailDesign['fields'];
  setSource(source: ThumbnailSource): void;
  /** Sets where `token` comes from (undefined: the source). */
  setField(token: TextToken, source: FieldSource | undefined): void;
  /** The library, read once. */
  library(): Promise<LibraryIndex>;
}

/** Most entries the picker lists at once. */
const LISTED = 100;

/** Lets the user choose a replay or a beatmap of `library`; null when the dialog is closed. */
function pickSource(
  kind: 'replay' | 'beatmap',
  library: Promise<LibraryIndex>,
): Promise<ThumbnailSource | null> {
  return new Promise((resolve) => {
    let chosen: ThumbnailSource | null = null;
    const dialog = openDialog({
      title: kind === 'replay' ? 'Choose a replay' : 'Choose a beatmap',
      name: 'thumbnail-source',
      size: 'md',
      onClose: () => resolve(chosen),
    });
    const search = el('input', {
      attrs: {
        type: 'search',
        placeholder: 'Search…',
        'aria-label': 'Search',
        'data-field': 'search',
      },
    });
    const list = el('div', { class: 'thumb-pick-list', attrs: { role: 'listbox' } }, [
      el('p', { class: 'studio-empty', text: 'Reading the library…' }),
    ]);
    dialog.body.append(el('label', { class: 'input search' }, [search]), list);
    const close = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    close.addEventListener('click', () => dialog.close());
    dialog.footer.append(close);
    search.focus();
    void library.then(
      (index) => {
        const entries =
          kind === 'replay'
            ? index.replays.map((replay) => ({
                label: replayLabel(replay),
                source: { kind: 'replay', replayId: replay.id } as ThumbnailSource,
              }))
            : [...index.difficulties.values()].map((difficulty) => ({
                label: difficultyLabel(difficulty),
                source: {
                  kind: 'beatmap',
                  beatmap: { setId: difficulty.setId, md5: difficulty.info.md5 },
                } as ThumbnailSource,
              }));
        const draw = (): void => {
          const query = foldName(search.value.trim());
          const matches = entries.filter((entry) => foldName(entry.label).includes(query));
          list.replaceChildren(
            ...matches.slice(0, LISTED).map((entry) => {
              const button = el('button', {
                class: 'thumb-pick',
                text: entry.label,
                attrs: { type: 'button', role: 'option', 'data-thumb-pick-item': '' },
              });
              button.addEventListener('click', () => {
                chosen = entry.source;
                dialog.close();
              });
              return button;
            }),
            ...(matches.length === 0
              ? [el('p', { class: 'studio-empty', text: 'Nothing matches.' })]
              : matches.length > LISTED
                ? [
                    el('p', {
                      class: 'studio-empty',
                      text: `and ${matches.length - LISTED} more: search to narrow them.`,
                    }),
                  ]
                : []),
          );
        };
        search.addEventListener('input', draw);
        draw();
      },
      (error: unknown) => {
        console.error(error);
        list.replaceChildren(
          el('p', { class: 'studio-empty', text: 'The library could not be read.' }),
        );
      },
    );
  });
}

/** The tab's content. */
export function dataContent(config: DataPanelConfig): HTMLElement[] {
  const source = config.source();
  const choose = (kind: 'replay' | 'beatmap'): void => {
    void pickSource(kind, config.library()).then((picked) => {
      if (picked === null) select.setValue(config.source().kind);
      else config.setSource(picked);
    });
  };
  const select = new Select<ThumbnailSource['kind']>({
    label: 'Data source',
    name: 'thumbnail-source',
    small: true,
    value: source.kind,
    options: [
      { value: 'project', label: 'This project’s replay' },
      { value: 'replay', label: 'Another replay…' },
      { value: 'beatmap', label: 'A beatmap…' },
    ],
    onChange: (kind) => {
      if (kind === 'project') config.setSource({ kind });
      else choose(kind);
    },
  });
  // The list offers a kind once it is chosen: another of the same kind is chosen here.
  const again =
    source.kind === 'project'
      ? null
      : el('button', {
          class: 'btn btn--sm',
          text: source.kind === 'replay' ? 'Choose another replay…' : 'Choose another beatmap…',
          attrs: { type: 'button', 'data-thumb': 'choose-source' },
        });
  if (again !== null && source.kind !== 'project') {
    const kind = source.kind;
    again.addEventListener('click', () => choose(kind));
  }
  const label = config.sourceLabel();
  const values = config.values();
  const fields = config.fields();
  const rows = tokensFor('thumbnail').map((token) => {
    const manual = fields[token]?.kind === 'manual' ? (fields[token] as { value: string }) : null;
    const box = el('input', {
      attrs: {
        type: 'checkbox',
        'aria-label': `{${token}} from the source`,
        'data-thumb-from-source': token,
        ...(manual === null ? { checked: '' } : {}),
      },
    });
    box.addEventListener('change', () =>
      config.setField(
        token,
        box.checked ? undefined : { kind: 'manual', value: values?.[token] ?? '' },
      ),
    );
    let value: HTMLElement;
    if (manual === null) {
      const known = values?.[token];
      value = el('span', {
        class: known ? 'thumb-field__value' : 'thumb-field__value faint',
        text: values === null ? '…' : known || '—',
      });
    } else {
      const input = el('input', {
        attrs: {
          type: 'text',
          maxlength: '500',
          value: manual.value,
          'aria-label': `{${token}}`,
          'data-thumb-manual': token,
        },
      });
      input.addEventListener('keydown', (event) => event.stopPropagation());
      input.addEventListener('change', () =>
        config.setField(token, { kind: 'manual', value: input.value }),
      );
      value = el('label', { class: 'input input--sm' }, [input]);
    }
    return el('div', { class: 'thumb-field' }, [box, el('code', { text: `{${token}}` }), value]);
  });
  return [
    section('Source', [
      select.element,
      ...(again === null ? [] : [again]),
      hint(
        label === null
          ? 'Reading the data…'
          : source.kind === 'project'
            ? `The project’s own play: ${label}.`
            : `${label}. Its stats are those the library lists (no osu! API data); the player’s and the score’s tokens of a beatmap are empty until typed in.`,
      ),
    ]),
    section('Fields', [
      hint(
        'Untick “From source” to type a value of your own; it is kept with the thumbnail style.',
      ),
      el('div', { class: 'thumb-fields' }, rows),
    ]),
  ];
}
