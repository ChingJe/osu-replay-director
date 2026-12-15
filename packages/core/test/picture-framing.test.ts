/**
 * Framing the chosen pictures of several targets at once: what a control shows of them (a value
 * or "differs"), which targets a change writes and which parts of their framing, and which sides
 * of a picture can be moved.
 */
import { describe, expect, it } from 'vitest';
import {
  changedFramePart,
  clampedFramePart,
  framingShown,
  movedPictureFrame,
  pictureOverflow,
  reframed,
  shownPicture,
} from '../src/index.ts';
import type { FramedPicture, FramingTarget } from '../src/index.ts';

const file = (letter: string) => ({
  sha256: letter.repeat(64),
  type: 'png' as const,
  name: `${letter}.png`,
});
const picture = (letter: string, x = 0, y = 0, scale = 1): FramedPicture => ({
  asset: file(letter),
  frame: { x, y, scale },
});
const NONE: FramedPicture = { asset: null, frame: { x: 0, y: 0, scale: 1 } };
/** A wide picture in a square frame: it overflows across only, until it is zoomed. */
const target = (own: FramedPicture | undefined, pixels = { w: 400, h: 200 }): FramingTarget => ({
  picture: own,
  frame: { w: 100, h: 100 },
  pixels,
});

describe('the picture row of several targets', () => {
  it('compares the file, not how it is framed', () => {
    const same = shownPicture([picture('a', 0.5, 0, 2), picture('a', -1, 1, 1)]);
    expect(same).toEqual(picture('a', 0.5, 0, 2));
  });

  it('is mixed for different files, and for a file against the data or no picture', () => {
    expect(shownPicture([picture('a'), picture('b')])).toBe('mixed');
    expect(shownPicture([picture('a'), undefined])).toBe('mixed');
    expect(shownPicture([picture('a'), NONE])).toBe('mixed');
    expect(shownPicture([undefined, NONE])).toBe('mixed');
  });

  it('shows what all share: the data’s, no picture, or one file', () => {
    expect(shownPicture([undefined, undefined])).toBeUndefined();
    expect(shownPicture([NONE, NONE])).toEqual(NONE);
  });
});

describe('what the framing control shows', () => {
  it('compares x, y and scale each on its own, a differing one shown as null', () => {
    const shown = framingShown([
      target(picture('a', 0.5, 0.25, 2)),
      target(picture('b', 0.5, -0.25, 2)),
      target(picture('a', 0.5, 0, 2)),
    ]);
    expect(shown).toMatchObject({ count: 3, first: 0, x: 0.5, y: null, scale: 2 });
  });

  it('counts only the targets that have a chosen picture, the first of them leading', () => {
    const shown = framingShown([
      target(undefined),
      target(NONE),
      target(picture('a', 0.2, 0, 1.5)),
      target(picture('a', 0.2, 0, 1.5)),
    ]);
    expect(shown).toMatchObject({ count: 2, first: 2, x: 0.2, scale: 1.5 });
  });

  it('is nothing while no target has a chosen picture', () => {
    expect(framingShown([target(undefined), target(NONE)])).toBeNull();
    expect(framingShown([])).toBeNull();
  });

  it('can move a side only where some picture overflows its frame', () => {
    // 400 x 200 in 100 x 100 is 200 x 100: it overflows across, not down.
    expect(framingShown([target(picture('a'))])!.movable).toEqual({ x: true, y: false });
    // Zoomed in it overflows down as well.
    expect(framingShown([target(picture('a', 0, 0, 2))])!.movable).toEqual({ x: true, y: true });
    // One target that can move down is enough for the field to stay on.
    expect(framingShown([target(picture('a')), target(picture('b', 0, 0, 3))])!.movable).toEqual({
      x: true,
      y: true,
    });
    // A square picture in a square frame fits both ways.
    expect(framingShown([target(picture('a'), { w: 50, h: 50 })])!.movable).toEqual({
      x: false,
      y: false,
    });
  });

  it('takes a picture whose size is not known yet to move', () => {
    const unknown = { ...target(picture('a')), pixels: undefined };
    expect(framingShown([unknown])!.movable).toEqual({ x: true, y: true });
  });

  it('takes float noise of the cover-fit for a fit', () => {
    // 22 x 1134 in a 233 x 233 frame: the cover-fit's height is off by 3e-14.
    expect(
      pictureOverflow({ w: 233, h: 233 }, { w: 22, h: 1134 }, { x: 0, y: 0, scale: 1 }),
    ).toEqual({
      x: false,
      y: true,
    });
    const moved = movedPictureFrame(
      { w: 233, h: 233 },
      { w: 22, h: 1134 },
      { x: 0, y: 0, scale: 1 },
      10,
      10,
    );
    expect(moved.x).toBe(0);
    expect(moved.y).not.toBe(0);
  });
});

describe('what a change writes', () => {
  const list = [picture('a', 0.5, 0.1, 1.5), undefined, picture('b', -0.5, 0.2, 3), NONE];

  it('sets only the part named in each target that has a chosen picture', () => {
    expect(reframed(list, { x: 0.25 })).toEqual([
      { target: 0, picture: picture('a', 0.25, 0.1, 1.5) },
      { target: 2, picture: picture('b', 0.25, 0.2, 3) },
    ]);
    expect(reframed(list, { scale: 2 }).map((write) => write.picture.frame)).toEqual([
      { x: 0.5, y: 0.1, scale: 2 },
      { x: -0.5, y: 0.2, scale: 2 },
    ]);
  });

  it('writes all three parts for a reset, and keeps each target’s own file', () => {
    const writes = reframed(list, { x: 0, y: 0, scale: 1 });
    expect(writes.map((write) => write.picture)).toEqual([picture('a'), picture('b')]);
  });

  it('leaves the targets the change does not change out when asked', () => {
    expect(reframed(list, { x: 0.5 }, true).map((write) => write.target)).toEqual([2]);
    expect(reframed(list, { x: 0.5, y: 0.1, scale: 1.5 }, true).map((w) => w.target)).toEqual([2]);
    expect(reframed([undefined, NONE], { x: 1 })).toEqual([]);
  });

  it('keeps each part within its limits', () => {
    expect(clampedFramePart({ x: 2, y: -3, scale: 9 })).toEqual({ x: 1, y: -1, scale: 4 });
    expect(clampedFramePart({ scale: 0.2 })).toEqual({ scale: 1 });
    expect(reframed(list, { x: 5 })[0]!.picture.frame.x).toBe(1);
  });

  it('does not change the pictures it was given', () => {
    const before = structuredClone(list);
    reframed(list, { x: 0 });
    expect(list).toEqual(before);
  });

  it('names the parts a framing changed', () => {
    expect(changedFramePart({ x: 0, y: 0, scale: 1 }, { x: 0.5, y: 0, scale: 1 })).toEqual({
      x: 0.5,
    });
    expect(changedFramePart({ x: 0, y: 0, scale: 1 }, { x: 0, y: 0, scale: 1 })).toEqual({});
  });
});
