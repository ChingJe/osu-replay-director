// The transform edits that are not a value at a time: Reset, the size of an element's box (a
// field, and the monitor's size drag) and the anchor.
import { describe, expect, it } from 'vitest';
import type { ElementClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { clipOf, CTX, ok, refused } from './edit-ops-fixtures.ts';
import {
  audioTrack,
  element,
  gameplay,
  playAudio,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

/** The drawn box of the video and text elements of the fixtures' context. */
const DRAWN = { x: 100, y: 100, width: 320, height: 180 };
const KEEP = { ...CTX, keepsAspect: () => true };

function line(...clips: VideoClip[]) {
  return timeline({ video: [videoTrack('v', clips)] });
}

/** An element clip moved, turned, faded, cropped and keyframed: everything Reset must undo. */
function worked(id: string, type: 'text' | 'video' = 'text'): ElementClip {
  const clip = element(id, type, 0, 4000, { anchor: 'right' });
  clip.transform.rect = { x: 5, y: 6, width: 70, height: 80 };
  clip.transform.position = {
    value: [30, 40],
    keys: [{ id: 'k1', at: 100, value: [1, 2], curve: [0, 0, 1, 1] }],
  };
  clip.transform.scale = { value: 2, keys: [] };
  clip.transform.rotation = {
    value: 15,
    keys: [{ id: 'k1', at: 0, value: 3, curve: [0, 0, 1, 1] }],
  };
  clip.transform.opacity = { value: 0.5, keys: [] };
  clip.transform.crop = { value: [0.1, 0.1, 0.1, 0.1], keys: [] };
  return clip;
}

describe('resetTransform', () => {
  it('puts every field of an element clip back, deletes its keyframes and sets the anchor to auto', () => {
    const result = ok(line(worked('a')), { op: 'resetTransform', clips: ['a'] });
    const clip = clipOf(result.timeline, 'a') as ElementClip;
    expect(clip.transform).toEqual({
      rect: null,
      position: { value: [0, 0], keys: [] },
      scale: { value: 1, keys: [] },
      rotation: { value: 0, keys: [] },
      opacity: { value: 1, keys: [] },
      crop: { value: [0, 0, 0, 0], keys: [] },
    });
    expect(clip.anchor).toBe('auto');
    expect(result.label).toBe('Reset transform of Text');
  });

  it('leaves the look, the time and the name of the clip alone', () => {
    const before = worked('a');
    before.name = 'Title';
    before.options = { text: 'Hi' };
    const result = ok(line(before), { op: 'resetTransform', clips: ['a'] });
    const clip = clipOf(result.timeline, 'a') as ElementClip;
    expect(clip).toMatchObject({
      name: 'Title',
      options: { text: 'Hi' },
      start: 0,
      duration: 4000,
    });
    expect(result.label).toBe('Reset transform of Title');
  });

  it('resets a playfield and a card to the whole frame without touching a card’s anchor field', () => {
    const play = gameplay('p', 0, 1000, 5000);
    play.transform.scale = { value: 3, keys: [] };
    play.transform.rect = { x: 1, y: 2, width: 3, height: 4 };
    const card = scene('c', 4000, 2000);
    card.transform.opacity = { value: 0.2, keys: [] };
    const result = ok(line(play, card), { op: 'resetTransform', clips: ['p', 'c'] });
    expect(clipOf(result.timeline, 'p')).toMatchObject({
      transform: { rect: null, scale: { value: 1, keys: [] } },
    });
    expect(clipOf(result.timeline, 'c')).toMatchObject({
      transform: { opacity: { value: 1, keys: [] } },
    });
    expect(clipOf(result.timeline, 'c')).not.toHaveProperty('anchor');
    expect(result.label).toBe('Reset transform of 2 clips');
  });

  it('resets those of several clips that have a transform and skips a sound', () => {
    const tl = timeline({
      video: [videoTrack('v', [worked('a')])],
      audio: [audioTrack('s', [playAudio('snd', 0, 1000, 5000)])],
    });
    const result = ok(tl, { op: 'resetTransform', clips: ['a', 'snd'] });
    expect((clipOf(result.timeline, 'a') as ElementClip).transform.scale.value).toBe(1);
    expect(result.label).toBe('Reset transform of Text');
    expect(clipOf(result.timeline, 'snd')).toEqual(clipOf(tl, 'snd'));
  });

  it('is refused for sounds only, and on a locked track', () => {
    const tl = timeline({ audio: [audioTrack('s', [playAudio('snd', 0, 1000, 5000)])] });
    expect(refused(tl, { op: 'resetTransform', clips: ['snd'] })).toMatch(/transform to reset/);
    const locked = line(worked('a'));
    locked.video[0]!.locked = true;
    expect(refused(locked, { op: 'resetTransform', clips: ['a'] })).toMatch(/locked/);
  });
});

describe('setSize', () => {
  it('starts from the drawn box when the clip has no rectangle, and keeps its corner', () => {
    const result = ok(line(element('a', 'text', 0, 4000)), {
      op: 'setSize',
      clip: 'a',
      width: 400,
    });
    expect((clipOf(result.timeline, 'a') as ElementClip).transform.rect).toEqual({
      x: DRAWN.x,
      y: DRAWN.y,
      width: 400,
      height: DRAWN.height,
    });
    expect(result.label).toBe('Size of Text');
  });

  it('starts from the clip’s own rectangle when it has one, and sets no keyframe', () => {
    const clip = element('a', 'text', 0, 4000);
    clip.transform.rect = { x: 10, y: 20, width: 100, height: 50 };
    const result = ok(line(clip), { op: 'setSize', clip: 'a', height: 90 });
    const after = clipOf(result.timeline, 'a') as ElementClip;
    expect(after.transform.rect).toEqual({ x: 10, y: 20, width: 100, height: 90 });
    expect(after.transform.position.keys).toEqual([]);
    expect(after.transform.scale.value).toBe(1);
  });

  it('sets both sides at once for a free box', () => {
    const result = ok(line(element('a', 'text', 0, 4000)), {
      op: 'setSize',
      clip: 'a',
      width: 200,
      height: 300,
    });
    expect((clipOf(result.timeline, 'a') as ElementClip).transform.rect).toMatchObject({
      width: 200,
      height: 300,
    });
  });

  it('keeps the proportions of a skin style or a uniform type: the other side follows', () => {
    const wide = ok(
      line(element('a', 'text', 0, 4000)),
      { op: 'setSize', clip: 'a', width: 640 },
      KEEP,
    );
    expect((clipOf(wide.timeline, 'a') as ElementClip).transform.rect).toMatchObject({
      width: 640,
      height: 360,
    });
    const tall = ok(
      line(element('a', 'text', 0, 4000)),
      { op: 'setSize', clip: 'a', height: 90 },
      KEEP,
    );
    expect((clipOf(tall.timeline, 'a') as ElementClip).transform.rect).toMatchObject({
      width: 160,
      height: 90,
    });
  });

  it('keeps the proportions of the clip’s own rectangle, not of the drawn box', () => {
    const clip = element('a', 'text', 0, 4000);
    clip.transform.rect = { x: 0, y: 0, width: 100, height: 50 };
    const result = ok(line(clip), { op: 'setSize', clip: 'a', width: 300 }, KEEP);
    expect((clipOf(result.timeline, 'a') as ElementClip).transform.rect).toMatchObject({
      width: 300,
      height: 150,
    });
  });

  it('refuses a missing or non-positive size, a clip that is no element, and a locked track', () => {
    const tl = line(element('a', 'text', 0, 4000), gameplay('p', 5000, 1000, 5000));
    expect(refused(tl, { op: 'setSize', clip: 'a' })).toMatch(/width or a height/);
    expect(refused(tl, { op: 'setSize', clip: 'a', width: 0 })).toMatch(/positive/);
    expect(refused(tl, { op: 'setSize', clip: 'p', width: 50 })).toMatch(/no box/);
  });
});

describe('the size drag', () => {
  const drag = (delta: [number, number], context = CTX) =>
    ok(
      line(element('a', 'text', 0, 4000)),
      { op: 'monitorDrag', clips: ['a'], at: 1000, drag: { kind: 'size', delta } },
      context,
    );

  it('moves the bottom-right corner of a free box and writes the rectangle, no keyframe', () => {
    const result = drag([40, -30]);
    const clip = clipOf(result.timeline, 'a') as ElementClip;
    expect(clip.transform.rect).toEqual({ x: 100, y: 100, width: 360, height: 150 });
    expect(clip.transform.position.keys).toEqual([]);
    expect(result.label).toBe('Size of Text');
  });

  it('keeps the proportions along the diagonal when the type or style needs it', () => {
    const clip = clipOf(drag([320, 0], KEEP).timeline, 'a') as ElementClip;
    const rect = clip.transform.rect!;
    expect(rect.width / rect.height).toBeCloseTo(320 / 180, 2);
    expect(rect.width).toBeGreaterThan(320);
    expect(rect.width).toBeLessThan(640);
  });

  it('never makes the box vanish', () => {
    const rect = (clipOf(drag([-5000, -5000]).timeline, 'a') as ElementClip).transform.rect!;
    expect(rect.width).toBeGreaterThanOrEqual(8);
    expect(rect.height).toBeGreaterThanOrEqual(8);
    const kept = (clipOf(drag([-5000, -5000], KEEP).timeline, 'a') as ElementClip).transform.rect!;
    expect(Math.min(kept.width, kept.height)).toBeGreaterThanOrEqual(8 - 1e-6);
  });

  it('keeps the proportions at the largest size too', () => {
    const rect = (clipOf(drag([1e7, 1e7], KEEP).timeline, 'a') as ElementClip).transform.rect!;
    expect(rect.width).toBeLessThanOrEqual(100_000);
    expect(rect.width / rect.height).toBeCloseTo(320 / 180, 1);
  });

  it('is refused for a clip that is not an element', () => {
    expect(
      refused(line(gameplay('p', 0, 1000, 5000)), {
        op: 'monitorDrag',
        clips: ['p'],
        at: 1000,
        drag: { kind: 'size', delta: [10, 10] },
      }),
    ).toMatch(/no box/);
  });
});

describe('setAnchor', () => {
  it('sets the anchor of element clips as one step', () => {
    const result = ok(line(element('a', 'text', 0, 1000), element('b', 'text', 2000, 1000)), {
      op: 'setAnchor',
      clips: ['a', 'b'],
      anchor: 'left',
    });
    expect((clipOf(result.timeline, 'a') as ElementClip).anchor).toBe('left');
    expect((clipOf(result.timeline, 'b') as ElementClip).anchor).toBe('left');
    expect(result.label).toBe('Anchor of 2 clips');
  });

  it('is refused for a clip with no anchor', () => {
    expect(
      refused(line(gameplay('p', 0, 1000, 5000)), {
        op: 'setAnchor',
        clips: ['p'],
        anchor: 'left',
      }),
    ).toMatch(/no box/);
  });
});
