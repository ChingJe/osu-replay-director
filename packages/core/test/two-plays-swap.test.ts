/** Swap sides: each play goes to the other's place, with what its user changed; twice is as before. */
import { describe, expect, it } from 'vitest';
import type {
  Crop,
  EditTimeline,
  ElementClip,
  FailClip,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import { leftPlayOf, lookOfTwoPlays } from '../src/edit/two-plays-sides.ts';
import { LEFT_PLAY_KEY } from '../src/styles/comparison-option.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { element, facts, timeline as timelineOf, videoTrack } from './edit-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';
import { newVideo, ofSecond, twoPlays } from './two-plays-fixtures.ts';

const PASSED = facts({});
const FAILED = facts({ end: 40_000, failTime: 40_000 });
const context: EditContext = { ...CTX, facts: twoPlays(FAILED, PASSED) };

const edited = (timeline: EditTimeline, edit: TimelineEdit, ctx = context): EditTimeline =>
  ok(timeline, edit, ctx).timeline;
const swapped = (timeline: EditTimeline, ctx = context) =>
  edited(timeline, { op: 'swapSides' }, ctx);
const clipOf = <C extends VideoClip = ElementClip>(timeline: EditTimeline, id: string): C =>
  clipPlaces(timeline).get(id)!.clip as C;

/** `timeline` with `change` made to the clip `id`. */
function changed<C extends VideoClip = ElementClip>(
  timeline: EditTimeline,
  id: string,
  change: (clip: C) => void,
): EditTimeline {
  const copy = structuredClone(timeline);
  change(clipOf<C>(copy, id));
  return copy;
}

const shapes = ['horizontal', 'vertical'] as const;

describe('swap sides', () => {
  it.each(LOOK_IDS.flatMap((look) => shapes.map((shape) => ({ look, shape }))))(
    'takes a video of $look, $shape, to the arrangement of the other side',
    ({ look, shape }) => {
      const before = newVideo(FAILED, PASSED, { look, shape });
      const after = swapped(before);
      expect(after).toEqual(newVideo(FAILED, PASSED, { look, shape, left: 2 }));
      expect(swapped(after)).toEqual(before);
    },
  );

  it('keeps what the user moved, sized, cropped and turned, in the mirror', () => {
    let before = newVideo(FAILED, PASSED);
    before = changed<PlayfieldClip>(before, 'playfield-1', ({ transform }) => {
      transform.position.value = [12.5, -30];
      transform.scale.value = 1.2;
    });
    before = changed<PlayfieldClip>(before, 'playfield-2', ({ transform }) => {
      transform.rect = { x: 1000.25, y: 300, width: 640, height: 480 };
      transform.crop.value = [0.4, 0.1, 0.05, 0];
    });
    before = changed(before, 'accuracy-1-clip', ({ transform }) => {
      transform.rotation.value = 5;
      transform.position.keys = [
        { id: 'k1', at: 1000, value: [0, 0], curve: [0, 0, 1, 1] },
        { id: 'k2', at: 2000, value: [40, 8], curve: [0, 0, 1, 1] },
      ];
    });
    const after = swapped(before);
    const first = clipOf<PlayfieldClip>(after, 'playfield-1').transform;
    expect(first.rect).toEqual({ x: 1056, y: 234, width: 768, height: 576 });
    expect(first.position.value).toEqual([-12.5, -30]);
    expect(first.scale.value).toBe(1.2);
    const second = clipOf<PlayfieldClip>(after, 'playfield-2').transform;
    expect(second.rect).toEqual({ x: 1920 - 1000.25 - 640, y: 300, width: 640, height: 480 });
    expect(second.crop.value).toEqual([0.05, 0.1, 0.4, 0]);
    const figures = clipOf(after, 'accuracy-1-clip').transform;
    expect(figures.rotation.value).toBe(5);
    expect(figures.position.keys.map(({ value }) => value)).toEqual([
      [0, 0],
      [-40, 8],
    ]);
    expect(swapped(after)).toEqual(before);
  });

  it('mirrors up and down in a vertical video, about the line the two meet at', () => {
    let before = newVideo(FAILED, PASSED, { shape: 'vertical' });
    before = changed<PlayfieldClip>(before, 'playfield-1', ({ transform }) => {
      transform.rect = { x: 100, y: 400, width: 800, height: 600 };
      transform.position.value = [3, 5];
      const cut: Crop = [0.1, 0.2, 0.3, 0.4];
      transform.crop.value = cut;
    });
    const after = swapped(before);
    const { rect, position, crop } = clipOf<PlayfieldClip>(after, 'playfield-1').transform;
    expect(rect).toEqual({ x: 100, y: 929.4, width: 800, height: 600 });
    expect(position.value).toEqual([3, -5]);
    expect(crop.value).toEqual([0.1, 0.4, 0.3, 0.2]);
    expect(swapped(after)).toEqual(before);
  });

  it('mirrors a crop that moves, and leaves a failure effect that fills the picture there', () => {
    let before = newVideo(FAILED, PASSED);
    before = changed<PlayfieldClip>(before, 'playfield-1', ({ transform }) => {
      transform.crop.keys = [
        { id: 'k', at: 1000, value: [0.4, 0.1, 0.05, 0], curve: [0, 0, 1, 1] },
      ];
    });
    before = changed<FailClip>(before, 'fail', ({ transform }) => {
      transform.rect = null;
      transform.position.value = [10, 0];
    });
    const after = swapped(before);
    const { keys } = clipOf<PlayfieldClip>(after, 'playfield-1').transform.crop;
    expect(keys.map(({ value }) => value)).toEqual([[0.05, 0.1, 0.4, 0]]);
    const { rect, position } = clipOf<FailClip>(after, 'fail').transform;
    expect([rect, position.value]).toEqual([null, [10, 0]]);
    expect(swapped(after)).toEqual(before);
  });

  it('moves no other clip: the song’s name, the backgrounds, a plain text, the sounds', () => {
    let before = newVideo(FAILED, PASSED);
    const caption = element('caption', 'text', 0, 5000, { options: { text: 'Grand final' } });
    caption.transform.rect = { x: 40, y: 40, width: 300, height: 60 };
    before = structuredClone(before);
    before.video.at(-1)!.clips.push(caption as never);
    const after = swapped(before);
    for (const id of ['caption', 'map-info-clip', 'background-gameplay']) {
      expect(clipOf(after, id)).toEqual(clipOf(before, id));
    }
    expect(after.audio).toEqual(before.audio);
    expect(after.groups).toEqual(before.groups);
    const outline = (timeline: EditTimeline) =>
      timeline.video.map(({ clips, ...track }) => [track, clips.map(({ id }) => id)]);
    expect(outline(after)).toEqual(outline(before));
  });

  it('takes along what the user added of a play: an element where it is drawn, a text with a name in it', () => {
    const before = structuredClone(newVideo(FAILED, PASSED));
    const combo = ofSecond(element('combo', 'combo', 0, 5000, { replay: { inPoint: 1000 } }));
    combo.transform.position.value = [10, 0];
    const label = element('label', 'text', 5000, 5000, { options: { text: 'By {player}' } });
    label.transform.rect = { x: 40, y: 40, width: 300, height: 60 };
    before.video.at(-1)!.clips.push(combo as never, label as never);
    const drawn = { x: 1500, y: 900, width: 200, height: 100 };
    const ctx = { ...context, resolvedRects: new Map([[lookKey(combo), drawn]]) };
    const after = swapped(before, ctx);
    const { rect, position } = clipOf(after, 'combo').transform;
    // Drawn at 1510 to 1710, so it goes to 210 to 410.
    expect(rect).toBeNull();
    expect(position.value).toEqual([210 - 1500, 0]);
    expect(clipOf(after, 'label').transform.rect!.x).toBe(1920 - 40 - 300);
    expect(swapped(after, ctx)).toEqual(before);
    const unknown = swapped(before);
    expect(clipOf(unknown, 'combo').transform).toEqual(clipOf(before, 'combo').transform);
  });

  it('works after clips were moved, cut and deleted', () => {
    let timeline = newVideo(FAILED, PASSED);
    timeline = edited(timeline, {
      op: 'split',
      clips: ['playfield-2', 'accuracy-2-clip'],
      at: 20_000,
      alone: false,
    });
    const ids = timeline.audio
      .find(({ id }) => id === 'gameplay-audio-of-2')!
      .clips.map(({ id }) => id);
    timeline = edited(timeline, { op: 'delete', clips: [ids[1]!], alone: false });
    timeline = edited(timeline, { op: 'delete', clips: ['comparison-clip'], alone: false });
    timeline = edited(timeline, {
      op: 'move',
      clips: ['player-info-1-clip'],
      delta: 2000,
      alone: false,
    });
    const after = swapped(timeline);
    expect(leftPlayOf(timeline)).toBe(1);
    expect(leftPlayOf(after)).toBe(2);
    const starts = (of: EditTimeline) =>
      of.video.map((track) => track.clips.map(({ start }) => start));
    expect(starts(after)).toEqual(starts(timeline));
    expect(swapped(after)).toEqual(timeline);
  });

  it('is refused in a video of one play and while a clip it moves is locked', () => {
    const { others: _, ...one } = newVideo(FAILED, PASSED);
    expect(applyEdit(one, { op: 'swapSides' }, context)).toMatchObject({ ok: false });
    const locked = structuredClone(newVideo(FAILED, PASSED));
    locked.video.find(({ id }) => id === 'accuracy-2')!.locked = true;
    expect(applyEdit(locked, { op: 'swapSides' }, context)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/locked/),
    });
    const other = structuredClone(newVideo(FAILED, PASSED));
    other.video.find(({ id }) => id === 'background')!.locked = true;
    ok(other, { op: 'swapSides' }, context);
  });
});

describe('the side of a play', () => {
  const pairs = ['comparison-clip', 'player-info-1-clip', 'accuracy-2-clip'];
  const plain = { styleId: 'builtin:accuracy.classic' };
  const sidesOfClips = (timeline: EditTimeline) =>
    pairs.map((id) => {
      const { [LEFT_PLAY_KEY]: left, side } = clipOf(timeline, id).options;
      return left ?? side;
    });

  it.each([
    { left: 1, sides: ['first', 'left', 'right'] },
    { left: 2, sides: ['second', 'right', 'left'] },
  ] as const)('stays through a reset and a new style, play $left left', ({ left, sides }) => {
    let video = newVideo(FAILED, PASSED);
    if (left === 2) video = swapped(video);
    expect(sidesOfClips(video)).toEqual(sides);
    for (const id of pairs) {
      const { type } = clipOf(video, id);
      const other = clipOf(newVideo(FAILED, PASSED, { look: 'riso' }), id).styleId;
      const reset = edited(video, { op: 'setLook', clips: [id], resetOptions: true });
      expect([type, ...sidesOfClips(reset)]).toEqual([type, ...sides]);
      const styled = edited(video, { op: 'setLook', clips: [id], styleId: other });
      expect([type, ...sidesOfClips(styled)]).toEqual([type, ...sides]);
    }
    const back = clipOf(video, 'accuracy-2-clip').styleId;
    const without = edited(video, { op: 'setLook', clips: ['accuracy-2-clip'], ...plain });
    expect(clipOf(without, 'accuracy-2-clip').options).not.toHaveProperty('side');
    const again = edited(without, { op: 'setLook', clips: ['accuracy-2-clip'], styleId: back });
    expect(sidesOfClips(again)).toEqual(sides);
  });

  it('is an option like the others in a video of one play', () => {
    const { styleId, options } = clipOf(newVideo(FAILED, PASSED), 'accuracy-2-clip');
    const at = { replay: { inPoint: 1000 } };
    const clip = element('one', 'accuracy', 0, 1000, { ...at, styleId, options });
    const one = timelineOf({ video: [videoTrack('v', [clip])] });
    const reset = edited(one, { op: 'setLook', clips: [clip.id], resetOptions: true });
    expect(clipOf(reset, clip.id).options.side).toBe('left');
  });
});

describe('who stands left', () => {
  it('is told by the playfields, moved ones too, and by the comparison where they stand level', () => {
    const video = newVideo(FAILED, PASSED);
    expect(leftPlayOf(video)).toBe(1);
    const dragged = changed<PlayfieldClip>(video, 'playfield-1', ({ transform }) => {
      transform.position.value = [1200, 0];
    });
    expect(leftPlayOf(dragged)).toBe(2);
    const moving = changed<PlayfieldClip>(video, 'playfield-1', ({ transform }) => {
      transform.position.keys = [{ id: 'k', at: 0, value: [1200, 0], curve: [0, 0, 1, 1] }];
    });
    expect(leftPlayOf(moving)).toBe(2);
    expect(leftPlayOf(newVideo(FAILED, PASSED, { shape: 'vertical', left: 2 }))).toBe(2);
    let level = newVideo(FAILED, PASSED, { left: 2 });
    for (const id of ['playfield-1', 'playfield-2']) {
      level = changed<PlayfieldClip>(level, id, (clip) => {
        clip.transform.rect = null;
      });
    }
    expect(leftPlayOf(level)).toBe(2);
    expect(leftPlayOf(swapped(level))).toBe(1);
  });

  it('has the look of the comparison, or of the elements there are', () => {
    const video = newVideo(FAILED, PASSED, { look: 'riso' });
    expect(lookOfTwoPlays(video)).toBe('riso');
    const other = changed(video, 'accuracy-1-clip', (clip) => {
      clip.styleId = 'builtin:accuracy.visor-pair';
    });
    expect(lookOfTwoPlays(other)).toBe('riso');
    const over = structuredClone(video);
    const styleId = 'builtin:accuracy.visor-pair';
    over.video.at(-1)!.clips.push(element('top', 'accuracy', 0, 1000, { styleId }) as never);
    expect(lookOfTwoPlays(over)).toBe('riso');
    const bare = edited(other, {
      op: 'delete',
      clips: ['comparison-clip', 'map-info-clip', 'player-info-1-clip'],
      alone: true,
    });
    expect(lookOfTwoPlays(bare)).toBe('visor');
    expect(lookOfTwoPlays({ video: [] })).toBe('arc');
  });
});
