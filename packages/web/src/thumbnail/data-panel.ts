/**
 * The thumbnail editor's Data tab: the data of this project's replay, and for each token whether
 * its value comes from the replay or is typed in ("From source" unticked). The values typed are
 * kept with the project, not with the thumbnail style: a style saved from it does not carry them.
 */

import { DEFAULT_PICTURE_FRAME, tokensFor } from '@ord/core';
import type {
  FieldSource,
  KeptPlayer,
  OsuKnownPlayer,
  TextToken,
  ThumbnailDesign,
  TextValues,
} from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { formRow } from '../ui/options-form.ts';
import type { FileChooser } from '../ui/options-form.ts';
import { countryControl, pictureControl } from '../ui/player-controls.ts';
import { playerFill } from '../ui/player-fill-list.ts';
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
  /** What the data gives for each token, before anything typed by hand; null while it is read. */
  sourceValues(): TextValues | null;
  /** The rows the thumbnail's style puts under `Country`, greyed when `off`. */
  countryRows(off: boolean): HTMLElement[];
  readonly files: FileChooser;
  toast(message: string): void;
  /** What the tab's values lack of the osu! website, above everything; null when nothing. */
  websiteLine(): HTMLElement | null;
  /** The rows that say which scores the thumbnail's place is among (its own Data), above the tokens. */
  boardRows(): HTMLElement[];
  /** Fills the thumbnail's player values in from a player looked up before. */
  fillPlayer(player: OsuKnownPlayer): void;
  /** The project's kept player, among those filled from. */
  keptPlayer(): KeptPlayer | undefined;
}

/** The tokens the Player section edits, as the Fields list's rows would. */
const PLAYER_TOKENS: readonly TextToken[] = ['player', 'rank'];

/** The tab's content. */
export function dataContent(config: DataPanelConfig): HTMLElement[] {
  const label = config.sourceLabel();
  const values = config.values();
  const fields = config.fields();
  const player = config.player();
  const rows = tokensFor('thumbnail')
    // The name, the rank and the country are the Player section's rows (the name and the rank
    // keep their value in the same field of the design as here); a country typed as a field before
    // the section existed still shows, so that it can be given back.
    .filter((token) =>
      token === 'country'
        ? fields.country?.kind === 'manual' && player?.country === undefined
        : !PLAYER_TOKENS.includes(token),
    )
    .map((token) => {
      const manual = fields[token]?.kind === 'manual' ? (fields[token] as { value: string }) : null;
      const box = el('input', {
        attrs: {
          type: 'checkbox',
          'aria-label': `{${token}} from the source`,
          'data-thumb-from-source': token,
          'data-focus-key': `from-source:${token}`,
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
  const line = config.websiteLine();
  return [
    ...(line === null ? [] : [line]),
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

/**
 * A row for `token` typed by hand, as a Fields row would store it (a `manual` source of the design's
 * `fields`): empty follows the data, whose value is the hint. `whole`: only a whole number.
 */
function tokenRow(config: DataPanelConfig, token: TextToken, whole: boolean): HTMLElement {
  const stored = config.fields()[token];
  const typed = stored?.kind === 'manual' ? stored.value : '';
  const source = config.sourceValues()?.[token] ?? '';
  const input = el('input', {
    attrs: {
      type: 'text',
      maxlength: '500',
      value: typed,
      placeholder: source === '' ? '—' : source,
      'aria-label': `{${token}}`,
      'data-thumb-manual': token,
    },
  });
  let kept = typed;
  const done = (): void => {
    const raw = input.value.trim();
    if (raw === kept) return;
    if (whole && raw !== '' && !/^\d+$/.test(raw)) {
      input.value = kept;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    kept = raw;
    config.setField(token, raw === '' ? undefined : { kind: 'manual', value: raw });
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      done();
      input.blur();
    }
  });
  input.addEventListener('change', done);
  input.addEventListener('blur', done);
  const row = formRow(
    `{${token}}`,
    el('label', { class: 'input input--sm' }, [input]),
    `player:${token}`,
  );
  row.classList.add('studio-row--player');
  row.append(
    resetButton(`{${token}}`, `thumb-player-reset-${token}`, typed !== '', () =>
      config.setField(token, undefined),
    ),
  );
  return row;
}

/** The thumbnail's own player values: {player}, {country}, the avatar layer's picture and {rank}, each shown in place of the data's. */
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
    targets: [{ picture: player?.avatar }],
    noun: 'thumbnails',
    files: config.files,
    framing: true,
    dataLabel: 'Website',
    toast: (message) => config.toast(message),
    choose: (asset) =>
      set(
        // As it is by now: the choice took a while.
        { ...config.player(), avatar: { asset, frame: { ...DEFAULT_PICTURE_FRAME } } },
        'Thumbnail avatar',
      ),
    none: () =>
      set(
        { ...player, avatar: { asset: null, frame: { ...DEFAULT_PICTURE_FRAME } } },
        'Thumbnail avatar',
      ),
    frames: (writes) => {
      const [write] = writes;
      if (write !== undefined) set({ ...player, avatar: write.picture }, 'Thumbnail avatar');
    },
  });
  const avatarRow = formRow('Avatar layer', avatar.control, 'player:avatar');
  avatarRow.classList.add('studio-row--player');
  avatarRow.dataset.tip =
    'A picture of your own sits under the layer’s frame. On the canvas, Shift+drag the layer moves it and the wheel over the layer zooms it.';
  avatarRow.append(
    resetButton('the avatar', 'thumb-player-reset-avatar', player?.avatar !== undefined, () =>
      without('avatar', 'Thumbnail avatar'),
    ),
  );
  const countryRow = formRow(
    '{country}',
    countryControl({
      value: player !== undefined && Object.hasOwn(player, 'country') ? player.country : undefined,
      data: config.sourceValues()?.country || null,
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
  const fromData = config.sourceValues();
  const noCountry =
    player !== undefined && Object.hasOwn(player, 'country')
      ? player.country === null
      : fromData !== null && !fromData.country;
  const heading = section('Player', [
    tokenRow(config, 'player', false),
    countryRow,
    ...config.countryRows(noCountry),
    avatarRow,
    ...(avatar.framing === null ? [] : [avatar.framing]),
    tokenRow(config, 'rank', true),
  ]);
  const head = heading.querySelector<HTMLElement>('.thumb-sec__head')!;
  head.dataset.tip =
    'The thumbnail’s own name, country, avatar and place. They belong to this video, and a saved style does not keep them.';
  const fill = playerFill({
    key: 'thumbnail',
    marker: ['data-thumb', 'player-fill'],
    toast: (message) => config.toast(message),
    kept: () => config.keptPlayer(),
    choose: (chosen) => config.fillPlayer(chosen),
  });
  head.append(fill.button);
  for (const node of fill.under(head)) heading.insertBefore(node, head.nextSibling);
  return heading;
}
