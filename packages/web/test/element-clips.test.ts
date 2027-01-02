/**
 * What the studio asks of the element clips of a time line: the types the Elements tab still
 * offers ("Not in the video"), and the box a picture or video of a given shape is put in.
 */
import { describe, expect, it } from 'vitest';
import { REFERENCE_FRAMES } from '@ord/core';
import { applyEdit, elementClipsOf, onePlay } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { addableTypes, addedBox } from '../src/project/element-clips.ts';
import { second } from '../../core/test/two-plays-fixtures.ts';
import { FACTS, STYLE_CONTEXT, newTimeline } from './project-fixtures.ts';

const CONTEXT = {
  ...STYLE_CONTEXT,
  facts: onePlay(FACTS),
  frameMs: 1000 / 60,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
};

/** `timeline` without the clips of `types`. */
function without(timeline: EditTimeline, types: readonly string[]): EditTimeline {
  const ids = elementClipsOf(timeline)
    .filter((clip) => types.includes(clip.type))
    .map((clip) => clip.id);
  const result = applyEdit(timeline, { op: 'delete', clips: ids, alone: true }, CONTEXT);
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

describe('the element types the library offers to add', () => {
  it('lists the types the time line has no clip of, in the order of the types', () => {
    const timeline = newTimeline();
    const present = new Set(elementClipsOf(timeline).map((clip) => clip.type));
    const offered = addableTypes(timeline);
    expect(offered.length).toBeGreaterThan(0);
    for (const type of offered) expect(present.has(type)).toBe(false);
    // The element types the user adds themselves (text, picture, video) are not listed.
    for (const type of ['text', 'image', 'video'] as const) expect(offered).not.toContain(type);
  });

  it('have the comparison only in a video of two plays', () => {
    const alone = newTimeline();
    const [entry] = second(0, 60_000);
    expect(addableTypes(alone)).not.toContain('comparison');
    expect(addableTypes({ ...alone, others: [entry!] })).toContain('comparison');
  });

  it('offers a type again once its last clip is gone, and no longer while a clip is there', () => {
    const timeline = newTimeline();
    expect(addableTypes(timeline)).not.toContain('score');
    expect(addableTypes(timeline)).not.toContain('combo');
    const bare = without(timeline, ['score', 'combo']);
    expect(addableTypes(bare)).toContain('score');
    expect(addableTypes(bare)).toContain('combo');
    expect(addableTypes(bare).indexOf('score')).toBeLessThan(addableTypes(bare).indexOf('combo'));
  });
});

describe('the box of an added picture or video', () => {
  it('is shaped like the file, in the area of the default box', () => {
    const rect = addedBox({ width: 400, height: 100 }, REFERENCE_FRAMES.horizontal);
    expect(rect.width / rect.height).toBeCloseTo(4, 1);
    expect(rect.width * rect.height).toBeCloseTo(320 * 180, -2);
    expect(rect.x + rect.width / 2).toBeCloseTo(960, 1);
    expect(rect.y + rect.height / 2).toBeCloseTo(540, 1);
    // A 16:9 file gets the default box as it was.
    expect(addedBox({ width: 1280, height: 720 }, REFERENCE_FRAMES.horizontal)).toEqual({
      x: 800,
      y: 450,
      width: 320,
      height: 180,
    });
  });

  it('stays within the frame for a very long or tall file, and defaults without a size', () => {
    for (const extreme of [
      addedBox({ width: 100_000, height: 100 }, REFERENCE_FRAMES.horizontal),
      addedBox({ width: 100, height: 100_000 }, REFERENCE_FRAMES.horizontal),
    ]) {
      // However extreme, a side stays long enough to pick the box up by, inside the frame.
      expect(Math.min(extreme.width, extreme.height)).toBeGreaterThanOrEqual(16);
      expect(extreme.x).toBeGreaterThanOrEqual(0);
      expect(extreme.y).toBeGreaterThanOrEqual(0);
      expect(extreme.x + extreme.width).toBeLessThanOrEqual(1920);
      expect(extreme.y + extreme.height).toBeLessThanOrEqual(1080);
    }
    const fallback = { x: 800, y: 450, width: 320, height: 180 };
    expect(addedBox(null, REFERENCE_FRAMES.horizontal)).toEqual(fallback);
    expect(addedBox({ width: 0, height: 10 }, REFERENCE_FRAMES.horizontal)).toEqual(fallback);
  });

  it('is in the middle of a vertical frame and within it', () => {
    const frame = REFERENCE_FRAMES.vertical;
    const middle = { x: 380, y: 870, width: 320, height: 180 };
    expect(addedBox(null, frame)).toEqual(middle);
    expect(addedBox({ width: 1280, height: 720 }, frame)).toEqual(middle);
    const wide = addedBox({ width: 100_000, height: 100 }, frame);
    expect(wide).toMatchObject({ x: 0, width: 1080 });
    expect(wide.y + wide.height / 2).toBe(960);
  });
});
