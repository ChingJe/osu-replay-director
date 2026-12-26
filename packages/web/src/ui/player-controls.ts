/**
 * The controls of the player values a clip or the thumbnail can override (see the core's
 * `PlayerOverrides`): a picture of the user's with its framing, and a country. The inspector's
 * Player section and the thumbnail's Data tab both build their rows from these, each with its own
 * way of storing what is chosen.
 */

import {
  COUNTRY_CODES,
  PLAYER_PICTURE_TYPES,
  countryNameOf,
  isChosenPicture,
  shownPicture,
} from '@ord/core';
import type { AssetRef, OptionSpec, OptionValue, OptionValues, PictureWrite } from '@ord/core';
import { assetName, assetType } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { icon } from './icons.ts';
import { optionRows } from './options-form.ts';
import type { FileChooser } from './options-form.ts';
import { framingEditor } from './picture-framing-editor.ts';
import type { PictureField, PictureTarget } from './picture-framing-editor.ts';
import { Select } from './select.ts';

export interface PictureControlConfig {
  /** `avatar` or `cover`: the `data-field` names, and the frame's proportions when a target has none. */
  readonly field: PictureField;
  /** The pictures the controls are for: one for a thumbnail, a clip's, every selected clip's or row's. */
  readonly targets: readonly PictureTarget[];
  /** The targets and who they are among, in the plural (`selected clips that show it`, `selected rows`). */
  readonly noun: string;
  readonly files: FileChooser;
  /** Whether the framing is offered (false while the field is greyed). */
  readonly framing: boolean;
  /** What a picture that follows the data is called (`Website`, `None`). */
  readonly dataLabel: string;
  /** Tells the user why a file is not taken. */
  toast(message: string): void;
  /** A file was chosen: it is shown framed the default way. */
  choose(asset: AssetRef): void;
  /** No picture at all. */
  none(): void;
  /** The pictures the framing changes to: one for each target that has a chosen picture and is changed. */
  frames(writes: readonly PictureWrite[]): void;
}

/** The kind of a picture the library holds, or null when it is not one a framed picture can be. */
function pictureRef(sha256: string): AssetRef | null {
  const type = assetType(sha256);
  if (type === null || !(PLAYER_PICTURE_TYPES as readonly string[]).includes(type)) return null;
  return { sha256, type: type as AssetRef['type'], name: assetName(sha256).slice(0, 255) };
}

/**
 * Asks for a picture of the library (its open dialog) and gives it as a reference; null when the
 * dialog was cancelled or the file is not a picture a clip can show (`toast` says why).
 */
export async function pickPicture(
  files: FileChooser,
  toast: (message: string) => void,
): Promise<AssetRef | null> {
  const picked = await files.pick(PLAYER_PICTURE_TYPES);
  if (picked === null) return null;
  const ref = pictureRef(picked);
  if (ref === null) toast('A picture can be a PNG, JPEG, WebP or GIF file.');
  return ref;
}

/** The picture of the file `sha256`, in a box. */
function pictureBox(sha256: string | null, label: string, className: string): HTMLElement {
  const box = el('span', { class: className, attrs: { 'aria-hidden': 'true' } });
  if (sha256 === null) box.append(el('span', { class: 'player-pic__none', text: label }));
  else
    box.append(el('img', { attrs: { src: `ord://asset/${sha256}`, alt: '', draggable: 'false' } }));
  return box;
}

/**
 * The picture's row control (what it shows, "Choose…", "No picture") and, when the framing is
 * offered, the framing editor under it (`framingEditor`). The row shows the picture itself: it is
 * `—` only while the targets have different files, whatever their framing.
 */
export function pictureControl(config: PictureControlConfig): {
  control: HTMLElement;
  framing: HTMLElement | null;
} {
  const value = shownPicture(config.targets.map((target) => target.picture));
  const own = value === 'mixed' ? undefined : value;
  const sha256 = own?.asset?.sha256 ?? null;
  const shown = value === 'mixed' ? '—' : own === undefined ? config.dataLabel : 'None';
  const choose = el('button', {
    class: 'btn btn--sm',
    text: 'Choose…',
    attrs: {
      type: 'button',
      'data-asset-pick': config.field,
      'data-focus-key': `pick:${config.field}`,
    },
  });
  choose.addEventListener('click', () => {
    choose.disabled = true;
    void config.files
      .pick(PLAYER_PICTURE_TYPES)
      .then((picked) => {
        if (picked === null) return;
        const ref = pictureRef(picked);
        if (ref === null) config.toast('A picture can be a PNG, JPEG, WebP or GIF file.');
        else config.choose(ref);
      })
      .finally(() => {
        choose.disabled = false;
      });
  });
  const none = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'No picture',
      'data-tip': 'No picture: the look draws the initial or leaves the frame empty',
      'data-studio': `player-none-${config.field}`,
    },
  });
  none.append(icon('x', 'sm'));
  none.disabled = value !== 'mixed' && own !== undefined && !isChosenPicture(own);
  const control = el('span', { class: 'player-pic' }, [
    pictureBox(sha256, shown, 'player-pic__thumb'),
    choose,
    none,
  ]);
  none.addEventListener('click', () => config.none());
  const framing =
    config.framing === true
      ? framingEditor({
          field: config.field,
          targets: config.targets,
          noun: config.noun,
          frames: (writes) => config.frames(writes),
        })
      : null;
  return { control, framing };
}

export interface CountryControlConfig {
  /** The code the target has of its own; null: no country; undefined: follows the data; `'mixed'`. */
  readonly value: string | null | undefined | 'mixed';
  /** The data's country, shown while the target follows it; null for none. */
  readonly data: string | null;
  /** A code was chosen, or null for no country. */
  choose(code: string | null): void;
}

/** The value of the "none" choice of {@link countryControl}. */
const NO_COUNTRY = '-';
/** The value of the "Mixed" choice shown when the clips differ. */
const MIXED = 'mixed';

export interface CountryOptionConfig {
  /** The option a style puts under `Country` (`under`), and every option of that style. */
  readonly spec: OptionSpec;
  readonly schema: readonly OptionSpec[];
  readonly values: OptionValues;
  /** The clips it is for differ. */
  readonly mixed: boolean;
  /** No country is drawn: there is nothing to choose a way of showing. */
  readonly off: boolean;
  choose(value: OptionValue): void;
}

/** The row of a style's option under `Country` (`Shown as`). */
export function countryOptionRow(config: CountryOptionConfig): HTMLElement {
  const { spec } = config;
  const [row] = optionRows(
    [spec],
    config.values,
    (_key, value) => config.choose(value),
    null,
    config.schema,
    undefined,
    config.mixed ? new Set([spec.key]) : undefined,
  );
  row!.classList.add('studio-row--player');
  row!.classList.toggle('studio-row--off', config.off);
  row!.inert = config.off;
  return row!;
}

/** A country chosen from the ISO codes; the data's own is selected while the target follows it. */
export function countryControl(config: CountryControlConfig): HTMLElement {
  // Codes are compared in capitals, as they are stored; the data's may come in any case.
  const data = config.data === null ? null : config.data.toUpperCase();
  const shown = config.value === undefined ? data : config.value;
  const codes = [...new Set([...COUNTRY_CODES, ...(data === null ? [] : [data])])];
  const select = new Select<string>({
    label: 'Country',
    name: 'player-country',
    small: true,
    options: [
      ...(shown === 'mixed' ? [{ value: MIXED, label: 'Mixed' }] : []),
      { value: NO_COUNTRY, label: '— None' },
      ...codes.map((code) => ({ value: code, label: `${code} · ${countryNameOf(code)}` })),
    ],
    value: shown === 'mixed' ? MIXED : (shown ?? NO_COUNTRY),
    onChange: (value) => {
      if (value !== MIXED) config.choose(value === NO_COUNTRY ? null : value);
    },
  });
  return select.element;
}
