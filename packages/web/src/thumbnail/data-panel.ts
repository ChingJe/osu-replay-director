/**
 * The thumbnail editor's Data tab: the data of this project's replay, and for each token whether
 * its value comes from the replay or is typed in ("From source" unticked). The values typed are
 * kept with the project, not with the thumbnail style: a style saved from it does not carry them.
 */

import { tokensFor } from '@ord/core';
import type { FieldSource, TextToken, ThumbnailDesign, TextValues } from '@ord/core';
import { el } from '../dom.ts';
import { hint, section } from './property-controls.ts';

export interface DataPanelConfig {
  /** What the data is of, in words; null while it is read. */
  sourceLabel(): string | null;
  /** The values as drawn (the source's, with those typed in); null while they are read. */
  values(): TextValues | null;
  fields(): ThumbnailDesign['fields'];
  /** Sets where `token` comes from (undefined: the source). */
  setField(token: TextToken, source: FieldSource | undefined): void;
  /** The rows that say which scores the thumbnail's place is among (its own Data), above the tokens. */
  boardRows(): HTMLElement[];
}

/** The tab's content. */
export function dataContent(config: DataPanelConfig): HTMLElement[] {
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
    ...config.boardRows(),
    section('Fields', [
      hint(label === null ? 'Reading the data…' : `The project’s own play: ${label}.`),
      hint(
        'Untick “From source” to type a value of your own; it belongs to this video, and a saved style does not keep it.',
      ),
      el('div', { class: 'thumb-fields' }, rows),
    ]),
  ];
}
