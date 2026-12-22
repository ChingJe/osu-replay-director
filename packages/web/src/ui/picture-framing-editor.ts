/**
 * The framing editor of the chosen pictures of one or several targets (clips, leaderboard rows,
 * best scores): the first target's picture in the frame the look draws (a mask over it) to drag
 * and zoom, number fields for its place across and down, the Scale slider and "Reset framing".
 * What the targets share is shown, `Mixed` where they differ; a change is written to every target
 * that has a chosen picture, the parts it names only (`reframed`), as one change.
 */

import {
  DEFAULT_PICTURE_FRAME,
  PICTURE_FRAME_LIMITS,
  changedFramePart,
  clampedFramePart,
  framedPictureRect,
  framingShown,
  isChosenPicture,
  movedPictureFrame,
  reframed,
  zoomedPictureFrame,
} from '@ord/core';
import type {
  FramedPicture,
  FramingShown,
  FramingTarget,
  PictureFrame,
  PictureWrite,
} from '@ord/core';
import { pictureSizeOf } from '../assets/picture-size.ts';
import { holdHalfDone } from '../project/half-done.ts';
import { el } from '../dom.ts';
import { numberField, rangeControl, shownNumber } from './options-form.ts';

/** The pictures a clip can have chosen for itself. */
export type PictureField = 'avatar' | 'cover';

/** The reference frame of each picture field, pixels: the framing preview keeps its proportions. */
const PICTURE_FRAMES: Readonly<Record<PictureField, { readonly w: number; readonly h: number }>> = {
  avatar: { w: 72, h: 72 },
  cover: { w: 282, h: 54 },
};

/**
 * A frame this much wider than it is high has the framing's row to itself, with the slider under
 * it: beside a frame of 72 pixels' height that wide, the panel has no room left for the slider.
 */
const WIDE_FRAME_RATIO = 1.25;

/** How long a wheel turn waits for the next before the framing is kept, ms. */
const WHEEL_QUIET_MS = 300;

/** What an axis field says while the pictures cannot be moved that way. */
const FITS_TIP = 'The picture fits the frame this way: zoom in to move it.';

/** What an axis field says while the pictures can be moved that way. */
const AXIS_TIPS = {
  x: 'Left −100 %, centred 0, right 100 %: the share of the picture that overflows the frame.',
  y: 'Top −100 %, centred 0, bottom 100 %: the share of the picture that overflows the frame.',
} as const;

/** One target of the framing editor. */
export interface PictureTarget {
  /** The picture the target has of its own; undefined follows the data. */
  readonly picture: FramedPicture | undefined;
  /**
   * The frame the style puts the picture in, in any unit (only its proportions are used): the
   * offsets of a framing are fractions of what overflows the frame, so a picture is placed the
   * way the target draws it only in a frame of the same proportions. Absent (the target draws
   * none at the playhead): the usual frame of the field.
   */
  readonly frameSize?: Readonly<{ w: number; h: number }> | undefined;
}

export interface FramingEditorConfig {
  /** `avatar` or `cover`: the `data-field` names, and the frame's proportions when a target has none. */
  readonly field: PictureField;
  readonly targets: readonly PictureTarget[];
  /** The targets and who they are among, in the plural: `selected clips that show it`, `selected rows`. */
  readonly noun: string;
  /** The pictures the framing changes to; `target` is an index into `targets`. */
  frames(writes: readonly PictureWrite[]): void;
}

/** The editor of `config.targets`' framing; null while none of them has a chosen picture. */
export function framingEditor(config: FramingEditorConfig): HTMLElement | null {
  const usual = PICTURE_FRAMES[config.field];
  const pictures = config.targets.map((target) => target.picture);
  /** The targets as the model reads them: their sizes come in as the files load. */
  const modelled = (): FramingTarget[] =>
    config.targets.map((target) => ({
      picture: target.picture,
      frame: target.frameSize ?? usual,
      pixels: isChosenPicture(target.picture)
        ? pictureSizeOf(target.picture.asset.sha256, refresh)
        : undefined,
    }));
  const shown = framingShown(modelled());
  if (shown === null) return null;
  const lead = config.targets[shown.first]!;
  const leadPicture = lead.picture;
  if (!isChosenPicture(leadPicture)) return null;
  const { asset } = leadPicture;
  const reference = lead.frameSize ?? usual;
  const ratio = reference.w / reference.h;
  const wide = ratio >= WIDE_FRAME_RATIO;
  /** The preview's own framing while it is dragged or zoomed: written when it is let go. */
  const frame: PictureFrame = { ...leadPicture.frame };
  const image = el('img', {
    attrs: { src: `ord://asset/${asset.sha256}`, alt: '', draggable: 'false' },
  });
  const several = config.targets.length > 1;
  const count =
    shown.count === config.targets.length
      ? `Set in all ${shown.count} ${config.noun}.`
      : `Set in ${shown.count} of the ${config.targets.length} ${config.noun}.`;
  const view = el(
    'div',
    {
      class: `player-frame${wide ? ' player-frame--wide' : ''}`,
      attrs: {
        'data-studio': `player-frame-${config.field}`,
        'data-tip': `Drag to move the picture inside the frame; the wheel zooms.${several ? ` ${count}` : ''}`,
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
  reset.disabled =
    shown.x === DEFAULT_PICTURE_FRAME.x &&
    shown.y === DEFAULT_PICTURE_FRAME.y &&
    shown.scale === DEFAULT_PICTURE_FRAME.scale;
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
  };
  image.addEventListener('load', place);
  place();
  /** Writes the parts `part` to every target that has a chosen picture and has it otherwise. */
  const keep = (part: Partial<PictureFrame>): void => {
    const writes = reframed(pictures, part, true);
    if (writes.length === 0) return;
    // The next write may come before the panel is drawn again, and must build on this one.
    for (const write of writes) pictures[write.target] = write.picture;
    config.frames(writes);
  };

  let wheel: { timer: ReturnType<typeof setTimeout>; release: () => void } | null = null;
  const stopWheel = (): void => {
    if (wheel === null) return;
    clearTimeout(wheel.timer);
    wheel.release();
    wheel = null;
  };
  const keepZoom = (): void => {
    stopWheel();
    keep({ scale: frame.scale });
  };

  // Drag: the picture follows the pointer; the sides it moved along are kept when it is let go.
  view.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || image.naturalWidth === 0) return;
    event.preventDefault();
    view.setPointerCapture(event.pointerId);
    // A zoom still waiting is written with the drag, as one change.
    const zoomed = wheel !== null;
    stopWheel();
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
    const stop = (): void => {
      release();
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', end);
      view.removeEventListener('pointercancel', end);
    };
    const release = holdHalfDone({ drop: stop, leave: stop });
    const end = (): void => {
      stop();
      keep({ ...(zoomed ? { scale: frame.scale } : {}), ...changedFramePart(from.frame, frame) });
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
  });

  // The wheel zooms; the scale is kept once the wheel has been still.
  view.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      frame.scale = zoomedPictureFrame(frame, event.deltaY).scale;
      place();
      stopWheel();
      wheel = {
        timer: setTimeout(keepZoom, WHEEL_QUIET_MS),
        release: holdHalfDone({ drop: stopWheel, leave: keepZoom }),
      };
    },
    { passive: false },
  );

  reset.addEventListener('click', () => keep({ ...DEFAULT_PICTURE_FRAME }));
  const axes = (['x', 'y'] as const).map((part) =>
    axisField(config.field, part, shown, frame, place, keep),
  );
  const { min, max } = PICTURE_FRAME_LIMITS.scale;
  const scale = rangeControl({
    label: 'Scale',
    name: `player-scale-${config.field}`,
    value: shown.scale ?? frame.scale,
    mixed: shown.scale === null,
    min,
    max,
    step: 0.01,
    scale: 100,
    unit: '%',
    live: (value) => {
      frame.scale = value;
      place();
    },
    commit: (value) => keep({ scale: value }),
  });
  /** Greys the axes no picture can move along; run again as the pictures' sizes become known. */
  function refresh(): void {
    const now = framingShown(modelled());
    if (now === null) return;
    for (const { part, cell, input } of axes) {
      const fits = !now.movable[part];
      cell.classList.toggle('player-framing__axis--fits', fits);
      cell.dataset.tip = fits ? FITS_TIP : AXIS_TIPS[part];
      input.disabled = fits;
    }
  }
  refresh();
  const partial = shown.count < config.targets.length;
  const of = el('span', {
    class: 'player-framing__of',
    text: partial ? `${shown.count} of ${config.targets.length}` : '',
    ...(partial ? { attrs: { 'data-tip': count } } : {}),
  });
  return el('div', { class: `player-framing${wide ? ' player-framing--wide' : ''}` }, [
    view,
    el(
      'div',
      { class: 'player-framing__axes' },
      axes.map(({ cell }) => cell),
    ),
    el('label', { class: 'player-framing__scale' }, [el('span', { text: 'Scale' }), scale]),
    el('div', { class: 'player-framing__foot' }, [reset, of]),
  ]);
}

/** The field of the place across (`x`) or down (`y`): −100 to 100 % of what overflows the frame. */
function axisField(
  field: PictureField,
  part: 'x' | 'y',
  shown: FramingShown,
  frame: PictureFrame,
  place: () => void,
  keep: (part: Partial<PictureFrame>) => void,
): { part: 'x' | 'y'; cell: HTMLElement; input: HTMLInputElement } {
  const { min, max } = PICTURE_FRAME_LIMITS.offset;
  const value = shown[part];
  const percent = (fraction: number): number => fraction * 100;
  /** The preview's place when the drag of the number began; null while none shows anything. */
  let before: number | null = null;
  const input = numberField({
    value: value === null ? null : percent(value),
    name: `player-${part}-${field}`,
    unit: '%',
    step: 1,
    scrub: {
      perPixel: (percent(max) - percent(min)) / 300,
      min: percent(min),
      max: percent(max),
      decimals: 0,
      live: (next) => {
        before ??= frame[part];
        frame[part] = clampedFramePart({ [part]: next / 100 })[part]!;
        place();
      },
      end: (next) => {
        before = null;
        keep({ [part]: next / 100 });
      },
      cancel: () => {
        if (before === null) return;
        frame[part] = before;
        before = null;
        place();
      },
    },
    onCommit: (next) => {
      const clamped = clampedFramePart({ [part]: next / 100 })[part]!;
      // The field says what is kept, though the same value kept again changes nothing.
      text.value = shownNumber(percent(clamped));
      keep({ [part]: clamped });
    },
  });
  const text = inputOf(input);
  if (value === null) text.placeholder = 'Mixed';
  const cell = el('div', { class: 'player-framing__axis' }, [
    el('span', { text: part.toUpperCase() }),
    input,
  ]);
  return { part, cell, input: text };
}

/** The input inside a number field. */
function inputOf(node: HTMLElement): HTMLInputElement {
  return node.querySelector('input')!;
}
