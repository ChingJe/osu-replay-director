/**
 * The controls of the player values a clip or the thumbnail can override (see the core's
 * `PlayerOverrides`): a picture of the user's with its framing, and a country. The inspector's
 * Player section and the thumbnail's Data tab both build their rows from these, each with its own
 * way of storing what is chosen.
 */

import {
  DEFAULT_PICTURE_FRAME,
  PICTURE_FRAME_LIMITS,
  countryNameOf,
  framedPictureRect,
  movedPictureFrame,
  zoomedPictureFrame,
} from '@ord/core';
import type { AssetRef, FramedPicture, PictureFrame } from '@ord/core';
import { PLAYER_PICTURE_TYPES } from '@ord/core';
import { assetName, assetType } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { COUNTRY_CODES } from './country-codes.ts';
import { icon } from './icons.ts';
import { rangeControl } from './options-form.ts';
import type { FileChooser } from './options-form.ts';
import { Select } from './select.ts';

/** The reference frame of each picture field, pixels: the framing preview keeps its proportions. */
export const PICTURE_FRAMES = {
  avatar: { w: 72, h: 72 },
  cover: { w: 282, h: 54 },
} as const;

/**
 * A frame this much wider than it is high has the framing's row to itself, with the slider under
 * it: beside a frame of 72 pixels' height that wide, the panel has no room left for the slider.
 */
const WIDE_FRAME_RATIO = 1.25;

/** How long a wheel turn waits for the next before the framing is kept, ms. */
const WHEEL_QUIET_MS = 300;

export interface PictureControlConfig {
  /** `avatar` or `cover`: the `data-field` names, and the frame's proportions when `frame` is not given. */
  readonly field: keyof typeof PICTURE_FRAMES;
  /**
   * The frame the style puts the picture in, in any unit (only its proportions are used): the
   * offsets of a framing are fractions of what overflows the frame, so a picture is placed
   * the way the clip draws it only in a frame of the same proportions. Absent (the clip draws
   * none at the playhead): the usual frame of the field.
   */
  readonly frameSize?: Readonly<{ w: number; h: number }> | undefined;
  /** The picture the target has of its own; undefined follows the data; `'mixed'` for clips that differ. */
  readonly value: FramedPicture | undefined | 'mixed';
  readonly files: FileChooser;
  /** Whether the framing is offered (one target with a picture of its own). */
  readonly framing: boolean;
  /** What a picture that follows the data is called (`Website`, `None`). */
  readonly dataLabel: string;
  /** Tells the user why a file is not taken. */
  toast(message: string): void;
  /** A file was chosen: it is shown framed the default way. */
  choose(asset: AssetRef): void;
  /** No picture at all. */
  none(): void;
  /** The framing is another. */
  frame(frame: PictureFrame): void;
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
  if (ref === null) toast('A picture can be a PNG, JPEG or WebP file.');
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
 * offered, the framing editor under it: the picture in the frame the look draws (a mask over it),
 * dragged to move, the wheel or the Scale slider to zoom, "Reset framing" to fill the frame again.
 */
export function pictureControl(config: PictureControlConfig): {
  control: HTMLElement;
  framing: HTMLElement | null;
} {
  const own = config.value === 'mixed' ? undefined : config.value;
  const sha256 = own?.asset?.sha256 ?? null;
  const shown = config.value === 'mixed' ? '—' : own === undefined ? config.dataLabel : 'None';
  const choose = el('button', {
    class: 'btn btn--sm',
    text: 'Choose…',
    attrs: { type: 'button', 'data-asset-pick': config.field },
  });
  choose.addEventListener('click', () => {
    choose.disabled = true;
    void config.files
      .pick(PLAYER_PICTURE_TYPES)
      .then((picked) => {
        if (picked === null) return;
        const ref = pictureRef(picked);
        if (ref === null) config.toast('A picture can be a PNG, JPEG or WebP file.');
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
  none.disabled = config.value !== 'mixed' && own !== undefined && own.asset === null;
  const control = el('span', { class: 'player-pic' }, [
    pictureBox(sha256, shown, 'player-pic__thumb'),
    choose,
    none,
  ]);
  none.addEventListener('click', () => config.none());
  const framing =
    config.framing && own !== undefined && own.asset !== null
      ? framingEditor(config, own.asset, own.frame)
      : null;
  return { control, framing };
}

/** The framing editor of one picture (see {@link pictureControl}). */
function framingEditor(
  config: PictureControlConfig,
  asset: AssetRef,
  start: Readonly<PictureFrame>,
): HTMLElement {
  const reference = config.frameSize ?? PICTURE_FRAMES[config.field];
  const ratio = reference.w / reference.h;
  const wide = ratio >= WIDE_FRAME_RATIO;
  const frame: PictureFrame = { ...start };
  const image = el('img', {
    attrs: { src: `ord://asset/${asset.sha256}`, alt: '', draggable: 'false' },
  });
  const view = el(
    'div',
    {
      class: `player-frame${wide ? ' player-frame--wide' : ''}`,
      attrs: {
        'data-studio': `player-frame-${config.field}`,
        'data-tip': 'Drag to move the picture inside the frame; the wheel zooms.',
      },
    },
    [image],
  );
  // The preview keeps the proportions of the frame: a wide one takes the row's width (one less
  // than twice as wide as high stops at a height of 96 pixels), the others a height of 72 pixels.
  view.style.aspectRatio = `${reference.w} / ${reference.h}`;
  if (!wide) view.style.width = `${Math.round(72 * ratio)}px`;
  else if (ratio < 2) view.style.maxWidth = `${Math.round(96 * ratio)}px`;
  const reset = el('button', {
    class: 'btn btn--sm',
    text: 'Reset framing',
    attrs: {
      type: 'button',
      'data-tip': 'Fill the frame, centred',
      'data-studio': `player-reframe-${config.field}`,
    },
  });
  const place = (): void => {
    if (image.naturalWidth === 0) return;
    const at = framedPictureRect(
      reference,
      { w: image.naturalWidth, h: image.naturalHeight },
      frame,
    );
    // Percent of the reference frame: the preview keeps its proportions at any width.
    Object.assign(image.style, {
      left: `${(at.x / reference.w) * 100}%`,
      top: `${(at.y / reference.h) * 100}%`,
      width: `${(at.w / reference.w) * 100}%`,
      height: `${(at.h / reference.h) * 100}%`,
    });
    reset.disabled =
      frame.x === DEFAULT_PICTURE_FRAME.x &&
      frame.y === DEFAULT_PICTURE_FRAME.y &&
      frame.scale === DEFAULT_PICTURE_FRAME.scale;
  };
  image.addEventListener('load', place);
  place();
  const keep = (): void => config.frame({ ...frame });

  // Drag: the picture follows the pointer; the framing is kept when it is let go.
  view.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || image.naturalWidth === 0) return;
    event.preventDefault();
    view.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY, frame: { ...frame } };
    const pixels = view.getBoundingClientRect().width / reference.w;
    const move = (next: PointerEvent): void => {
      const dx = (next.clientX - from.x) / pixels;
      const dy = (next.clientY - from.y) / pixels;
      Object.assign(
        frame,
        movedPictureFrame(
          reference,
          { w: image.naturalWidth, h: image.naturalHeight },
          from.frame,
          dx,
          dy,
        ),
      );
      place();
    };
    const end = (): void => {
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', end);
      view.removeEventListener('pointercancel', end);
      if (frame.x !== from.frame.x || frame.y !== from.frame.y) keep();
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
  });

  // The wheel zooms; the framing is kept once the wheel has been still.
  let timer: ReturnType<typeof setTimeout> | null = null;
  view.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      frame.scale = zoomedPictureFrame(frame, event.deltaY).scale;
      place();
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(keep, WHEEL_QUIET_MS);
    },
    { passive: false },
  );

  reset.addEventListener('click', () => config.frame({ ...DEFAULT_PICTURE_FRAME }));
  const { min, max } = PICTURE_FRAME_LIMITS.scale;
  const scale = rangeControl({
    label: 'Scale',
    name: `player-scale-${config.field}`,
    value: frame.scale,
    min,
    max,
    step: 0.01,
    scale: 100,
    unit: '%',
    live: (value) => {
      frame.scale = value;
      place();
    },
    commit: (value) => {
      frame.scale = value;
      keep();
    },
  });
  return el('div', { class: `player-framing${wide ? ' player-framing--wide' : ''}` }, [
    view,
    el('div', { class: 'player-framing__ctl' }, [
      el('label', { class: 'player-framing__scale' }, [el('span', { text: 'Scale' }), scale]),
      reset,
    ]),
  ]);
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
