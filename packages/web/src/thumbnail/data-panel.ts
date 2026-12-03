/**
 * The thumbnail editor's Data tab: the data of this project's replay, and for each token whether
 * its value comes from the replay or is typed in ("From source" unticked). The values typed are
 * kept with the project, not with the thumbnail style: a style saved from it does not carry them.
 */

import { DEFAULT_PICTURE_FRAME, tokensFor } from '@ord/core';
import type { FieldSource, FramedPicture, TextToken, ThumbnailDesign, TextValues } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { formRow } from '../ui/options-form.ts';
import type { FileChooser } from '../ui/options-form.ts';
import { countryControl, pictureControl } from '../ui/player-controls.ts';
import { hint, section } from './property-controls.ts';

export interface DataPanelConfig {
  /** What the data is of, in words; null while it is read. */
  sourceLabel(): string | null;
  /** The values as drawn (the source's, with those typed in); null while they are read. */
  values(): TextValues | null;
  fields(): ThumbnailDesign['fields'];
  /** Sets where `token` comes from (undefined: the source). */
  setField(token: TextToken, source: FieldSource | undefined): void;
  /** The avatar and country typed for the thumbnail (undefined: the data's). */
  player(): ThumbnailDesign['player'];
  /** Sets the thumbnail's player values (undefined: none typed), as one step called `label`. */
  setPlayer(player: ThumbnailDesign['player'], label: string): void;
  /** The country the data gives for the play, as a code; null when it gives none. */
  dataCountry(): string | null;
  readonly files: FileChooser;
  toast(message: string): void;
  /** The rows that say which scores the thumbnail's place is among (its own Data), above the tokens. */
  boardRows(): HTMLElement[];
}

/** The tab's content. */
export function dataContent(config: DataPanelConfig): HTMLElement[] {
  const label = config.sourceLabel();
  const values = config.values();
  const fields = config.fields();
  const player = config.player();
  const rows = tokensFor('thumbnail')
    // The country is the Player section's; one typed as a field before it was kept still shows.
    .filter(
      (token) =>
        token !== 'country' || (fields.country?.kind === 'manual' && player?.country === undefined),
    )
    .map((token) => {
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
    playerSection(config),
    section('Fields', [
      hint(label === null ? 'Reading the data…' : `The project’s own play: ${label}.`),
      hint(
        'Untick “From source” to type a value of your own; it belongs to this video, and a saved style does not keep it.',
      ),
      el('div', { class: 'thumb-fields' }, rows),
    ]),
  ];
}

/** A button that gives the data's value of a player field back. */
function resetButton(label: string, name: string, shown: boolean, onClick: () => void) {
  const button = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': `Reset ${label}`,
      'data-tip': 'Back to the website’s',
      'data-studio': name,
    },
  });
  button.append(icon('rotate-ccw', 'sm'));
  button.style.visibility = shown ? 'visible' : 'hidden';
  button.addEventListener('click', onClick);
  return button;
}

/** The thumbnail's own avatar and country: the values it shows in place of the data's. */
function playerSection(config: DataPanelConfig): HTMLElement {
  const player = config.player();
  const set = (next: NonNullable<ThumbnailDesign['player']>, label: string): void =>
    config.setPlayer(next, label);
  const without = (field: 'avatar' | 'country', label: string): void => {
    const { [field]: _removed, ...rest } = player ?? {};
    config.setPlayer(Object.keys(rest).length === 0 ? undefined : rest, label);
  };
  const avatar = pictureControl({
    field: 'avatar',
    value: player?.avatar,
    files: config.files,
    framing: true,
    dataLabel: 'Website',
    toast: (message) => config.toast(message),
    choose: (asset) =>
      set(
        { ...player, avatar: { asset, frame: { ...DEFAULT_PICTURE_FRAME } } },
        'Thumbnail avatar',
      ),
    none: () =>
      set(
        { ...player, avatar: { asset: null, frame: { ...DEFAULT_PICTURE_FRAME } } },
        'Thumbnail avatar',
      ),
    frame: (frame) => {
      const own: FramedPicture | undefined = player?.avatar;
      if (own?.asset != null)
        set({ ...player, avatar: { asset: own.asset, frame } }, 'Thumbnail avatar');
    },
  });
  const avatarRow = formRow('Avatar', avatar.control, 'player:avatar');
  avatarRow.classList.add('studio-row--player');
  avatarRow.append(
    resetButton('the avatar', 'thumb-player-reset-avatar', player?.avatar !== undefined, () =>
      without('avatar', 'Thumbnail avatar'),
    ),
  );
  const countryRow = formRow(
    'Country',
    countryControl({
      value: player !== undefined && Object.hasOwn(player, 'country') ? player.country : undefined,
      data: config.dataCountry(),
      choose: (code) => set({ ...player, country: code }, 'Thumbnail country'),
    }),
    'player:country',
  );
  countryRow.classList.add('studio-row--player');
  countryRow.append(
    resetButton('the country', 'thumb-player-reset-country', player?.country !== undefined, () =>
      without('country', 'Thumbnail country'),
    ),
  );
  return section('Player', [
    hint(
      'The avatar layer, the style’s picture and {country}. It belongs to this video, and a saved style does not keep it.',
    ),
    avatarRow,
    ...(avatar.framing === null ? [] : [avatar.framing]),
    countryRow,
  ]);
}
