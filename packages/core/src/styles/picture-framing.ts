/**
 * Framing the pictures several targets (clips, leaderboard rows, best scores) chose for
 * themselves: what one control shows of them, and what a change writes into each. Every target
 * keeps its own framing; a change only sets the same value into the part it names.
 */

import type { AssetRef } from '../asset-refs.ts';
import { clampedFramePart, pictureOverflow } from './picture-frame.ts';
import type { PictureFrame } from './picture-frame.ts';
import type { FramedPicture } from './player-overrides.ts';

/** A framed picture whose file is a picture the user chose (not the data's, not "no picture"). */
export type ChosenPicture = FramedPicture & { asset: AssetRef };

/** Whether `picture` is a picture the user chose: the only kind that has a framing to change. */
export function isChosenPicture(picture: FramedPicture | undefined): picture is ChosenPicture {
  return picture?.asset != null;
}

/**
 * What a picture row of several targets shows: the first target's picture while they all have the
 * same file (or all follow the data, or all have none), `'mixed'` when they differ. Only the
 * file is compared, not how it is framed.
 */
export function shownPicture(
  pictures: readonly (FramedPicture | undefined)[],
): FramedPicture | undefined | 'mixed' {
  const same = (a: FramedPicture | undefined, b: FramedPicture | undefined): boolean =>
    a === undefined || b === undefined
      ? a === b
      : (a.asset === null) === (b.asset === null) && a.asset?.sha256 === b.asset?.sha256;
  return pictures.every((picture) => same(picture, pictures[0])) ? pictures[0] : 'mixed';
}

/** One target of a framing control. */
export interface FramingTarget {
  /** The picture the target has of its own; undefined follows the data. */
  readonly picture: FramedPicture | undefined;
  /** The frame its style draws the picture in, in any unit (its proportions count). */
  readonly frame: Readonly<{ w: number; h: number }>;
  /** The picture's pixels; undefined while they are not known (the picture is then taken to move). */
  readonly pixels: Readonly<{ w: number; h: number }> | undefined;
}

/** What a framing control shows of the targets that have a chosen picture. */
export interface FramingShown {
  /** How many targets have a chosen picture. */
  readonly count: number;
  /** The index of the first of them: the control's preview shows it. */
  readonly first: number;
  /** The value they share, or null when they differ. */
  readonly x: number | null;
  readonly y: number | null;
  readonly scale: number | null;
  /** Whether the picture of any of them can be moved across and down in its frame now. */
  readonly movable: Readonly<{ x: boolean; y: boolean }>;
}

/** What a framing control shows of `targets`; null when none has a chosen picture. */
export function framingShown(targets: readonly FramingTarget[]): FramingShown | null {
  const chosen = targets.flatMap((target, index) =>
    isChosenPicture(target.picture) ? [{ target, picture: target.picture, index }] : [],
  );
  if (chosen.length === 0) return null;
  const shared = (part: keyof PictureFrame): number | null => {
    const first = chosen[0]!.picture.frame[part];
    return chosen.every(({ picture }) => picture.frame[part] === first) ? first : null;
  };
  const movable = { x: false, y: false };
  for (const { target, picture } of chosen) {
    const overflow =
      target.pixels === undefined
        ? { x: true, y: true }
        : pictureOverflow(target.frame, target.pixels, picture.frame);
    movable.x ||= overflow.x;
    movable.y ||= overflow.y;
  }
  return {
    count: chosen.length,
    first: chosen[0]!.index,
    x: shared('x'),
    y: shared('y'),
    scale: shared('scale'),
    movable,
  };
}

/** A picture to write into the target at `target` (an index into the list the change was made for). */
export interface PictureWrite {
  readonly target: number;
  readonly picture: ChosenPicture;
}

/**
 * What setting the parts of the framing `part` writes: for each target that has a chosen picture,
 * its picture with only those parts set (clamped to their limits), the others kept as that target
 * has them. Targets without a chosen picture are left out. With `onlyChanged`, so are those the
 * change leaves as they are.
 */
export function reframed(
  pictures: readonly (FramedPicture | undefined)[],
  part: Readonly<Partial<PictureFrame>>,
  onlyChanged = false,
): PictureWrite[] {
  const set = clampedFramePart(part);
  return pictures.flatMap((picture, target) => {
    if (!isChosenPicture(picture)) return [];
    const frame = { ...picture.frame, ...set };
    const changed = (Object.keys(frame) as (keyof PictureFrame)[]).some(
      (key) => frame[key] !== picture.frame[key],
    );
    return onlyChanged && !changed ? [] : [{ target, picture: { asset: picture.asset, frame } }];
  });
}
