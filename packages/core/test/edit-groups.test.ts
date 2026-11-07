import { describe, expect, it } from 'vitest';
import type { AudioGroup, EditTimeline, VideoTrack } from '../src/edit/edit-timeline.ts';
import { drawOrder, groupPivot, unitEdgeMembers, unitsOf } from '../src/edit/groups.ts';
import type { LayoutRect } from '../src/layout/resolution.ts';
import {
  audioTrack,
  element,
  fail,
  gameplay,
  media,
  scene,
  timeline,
  transform,
  videoGroup,
  videoTrack,
} from './edit-fixtures.ts';

const FRAME = 1000 / 60;
const NO_RECTS = new Map<string, LayoutRect>();

describe('unitsOf', () => {
  const grouped = (b: VideoTrack['clips']): EditTimeline =>
    timeline({
      video: [
        videoTrack('main', []),
        videoTrack('a', [element('c1', 'x', 0, 1000), element('c2', 'x', 1000, 1000)], {
          group: 'g',
        }),
        videoTrack('b', b, { group: 'g' }),
      ],
      groups: [videoGroup('g')],
    });

  it('joins clips that overlap in time, not those that only touch', () => {
    expect(unitsOf(grouped([element('d1', 'x', 500, 300)]), 'g')).toEqual([
      { start: 0, end: 1000, clips: ['c1', 'd1'] },
      { start: 1000, end: 2000, clips: ['c2'] },
    ]);
    // A clip touching both does not join them.
    expect(unitsOf(grouped([element('d1', 'x', 2000, 300)]), 'g')).toHaveLength(3);
  });

  it('makes one unit of the whole group when a clip spans it', () => {
    expect(unitsOf(grouped([element('d1', 'x', 0, 5000)]), 'g')).toEqual([
      { start: 0, end: 5000, clips: ['c1', 'd1', 'c2'] },
    ]);
  });

  it('counts disabled clips', () => {
    const bridge = element('d1', 'x', 900, 200, { disabled: true });
    expect(unitsOf(grouped([bridge]), 'g')).toEqual([
      { start: 0, end: 2000, clips: ['c1', 'd1', 'c2'] },
    ]);
  });

  it('reads gameplay clips at the clock rate, and audio groups too', () => {
    const value = timeline({
      clockRate: 2,
      video: [
        videoTrack('a', [gameplay('p', 0, 0, 4000)], { group: 'g' }),
        videoTrack('b', [element('e', 'x', 1999, 10)], { group: 'g' }),
      ],
      audio: [audioTrack('s', [media('m1', 0, 100), media('m2', 50, 100)], { group: 'h' })],
      groups: [
        videoGroup('g'),
        {
          id: 'h',
          kind: 'audio',
          name: 'H',
          collapsed: false,
          locked: false,
          muted: false,
          adjust: { volumeDb: { value: 0, keys: [] } },
        } as AudioGroup,
      ],
    });
    expect(unitsOf(value, 'g')).toEqual([{ start: 0, end: 2009, clips: ['p', 'e'] }]);
    expect(unitsOf(value, 'h')).toEqual([{ start: 0, end: 150, clips: ['m1', 'm2'] }]);
    expect(() => unitsOf(value, 'nothing')).toThrow(RangeError);
  });

  it('gives the members level with a unit’s edge, within half a frame', () => {
    const value = grouped([element('d1', 'x', 8, 992), element('d2', 'x', 1005, 990)]);
    const [first] = unitsOf(value, 'g');
    expect(unitEdgeMembers(value, first!, 'start', FRAME)).toEqual(['c1', 'd1']);
    expect(unitEdgeMembers(value, first!, 'end', FRAME)).toEqual(['c1', 'd1']);
    const all = { clips: ['c1', 'c2', 'd1', 'd2'] };
    expect(unitEdgeMembers(value, all, 'end', FRAME)).toEqual(['c2', 'd2']);
    expect(unitEdgeMembers(value, all, 'start', 1)).toEqual(['c1']);
    expect(unitEdgeMembers(value, { clips: ['missing'] }, 'start', FRAME)).toEqual([]);
  });
});

describe('drawOrder', () => {
  const tracks = (
    priorities: (number | null)[],
    groupOf: (i: number) => string | null = () => null,
  ) => priorities.map((priority, i) => videoTrack(`t${i}`, [], { priority, group: groupOf(i) }));

  it('is the position when no priority is set', () => {
    expect(drawOrder(timeline({ video: tracks([null, null, null, null]) }))).toEqual([0, 1, 2, 3]);
  });

  it('puts a positive priority in front of every track without one, a negative one behind', () => {
    expect(drawOrder(timeline({ video: tracks([5, null, null, null]) }))).toEqual([1, 2, 3, 0]);
    expect(drawOrder(timeline({ video: tracks([null, null, null, -5]) }))).toEqual([3, 0, 1, 2]);
    expect(drawOrder(timeline({ video: tracks([2, -1, 7, -3]) }))).toEqual([3, 1, 0, 2]);
  });

  it('orders equal priorities by position', () => {
    expect(drawOrder(timeline({ video: tracks([2, null, 2, null]) }))).toEqual([1, 3, 0, 2]);
  });

  it('takes the group’s priority for members without their own, a member’s own first', () => {
    const inGroup = (i: number) => (i === 1 || i === 2 ? 'g' : null);
    const value = timeline({
      video: tracks([null, null, null, null, null], inGroup),
      groups: [videoGroup('g', { priority: 1 })],
    });
    // The group moves together and stays together.
    expect(drawOrder(value)).toEqual([0, 3, 4, 1, 2]);
    value.video[2]!.priority = -1;
    expect(drawOrder(value)).toEqual([2, 0, 3, 4, 1]);
    value.groups[0] = videoGroup('g', { priority: -4 });
    expect(drawOrder(value)).toEqual([1, 2, 0, 3, 4]);
  });

  it('does not depend on the order of the groups or anything but the tracks', () => {
    const value = timeline({
      video: tracks([null, 3, null, null, -2], (i) => (i < 2 ? 'g' : i < 4 ? 'h' : null)),
      groups: [videoGroup('g', { priority: 3 }), videoGroup('h', { priority: -3 })],
    });
    const once = drawOrder(value);
    const reversed = { ...value, groups: [...value.groups].reverse() };
    expect(drawOrder(reversed)).toEqual(once);
    expect(once).toEqual([2, 3, 4, 0, 1]);
  });
});

describe('groupPivot', () => {
  const box = (x: number, y: number, w: number, h: number): LayoutRect => ({
    x,
    y,
    width: w,
    height: h,
  });

  /** A group `g` of two tracks: `a` with clips of the given boxes, `b` with one more. */
  function pivoted(extra: Partial<VideoTrack> = {}): EditTimeline {
    const first = element('c1', 'x', 0, 1000, { transform: transform(box(100, 100, 320, 180)) });
    const second = element('c2', 'y', 500, 1000, {
      transform: transform(box(1000, 600, 200, 100)),
    });
    return timeline({
      video: [
        videoTrack('main', []),
        videoTrack('a', [first], { group: 'g', ...extra }),
        videoTrack('b', [second], { group: 'g' }),
      ],
      groups: [videoGroup('g')],
    });
  }

  it('returns a fixed pivot as it is', () => {
    const value = pivoted();
    value.groups[0] = videoGroup('g', { adjust: { ...videoGroup('g').adjust, pivot: [12, 34] } });
    expect(groupPivot(value, 'g', 700, NO_RECTS, FRAME)).toEqual([12, 34]);
    expect(groupPivot(value, 'g', 99_999, NO_RECTS, FRAME)).toEqual([12, 34]);
  });

  it('is the centre of the union of the members’ own boxes', () => {
    const value = pivoted();
    // Only c1: its box's centre.
    expect(groupPivot(value, 'g', 100, NO_RECTS, FRAME)).toEqual([260, 190]);
    // Both: from (100, 100) to (1200, 700).
    expect(groupPivot(value, 'g', 700, NO_RECTS, FRAME)).toEqual([650, 400]);
    // Only c2.
    expect(groupPivot(value, 'g', 1200, NO_RECTS, FRAME)).toEqual([1100, 650]);
  });

  it('counts a play as a member through the whole window of a card join on the card side', () => {
    const crossfade = {
      kind: 'crossfade',
      durationMs: 400,
      align: 'card',
      fadeGameplaySound: false,
    } as const;
    const card = scene('k', 0, 1000, { transform: transform(box(0, 0, 100, 100)) });
    const play = gameplay('p', 1000, 0, 1000, {
      transitionIn: crossfade,
      transform: transform(box(500, 500, 100, 100)),
    });
    const value = timeline({
      video: [videoTrack('a', [card, play], { group: 'g' })],
      groups: [videoGroup('g')],
    });
    // The window is [600, 1000): the play is drawn from 600 (held), before its own start.
    expect(groupPivot(value, 'g', 500, NO_RECTS, FRAME)).toEqual([50, 50]);
    expect(groupPivot(value, 'g', 700, NO_RECTS, FRAME)).toEqual([300, 300]);
    expect(groupPivot(value, 'g', 1100, NO_RECTS, FRAME)).toEqual([550, 550]);
    // A card after the play: the play is a member through the window on the card.
    const after = timeline({
      video: [
        videoTrack(
          'a',
          [
            gameplay('p', 0, 0, 1000, { transform: transform(box(500, 500, 100, 100)) }),
            scene('k', 1000, 1000, {
              transitionIn: crossfade,
              transform: transform(box(0, 0, 100, 100)),
            }),
          ],
          { group: 'g' },
        ),
      ],
      groups: [videoGroup('g')],
    });
    expect(groupPivot(after, 'g', 1200, NO_RECTS, FRAME)).toEqual([300, 300]);
    expect(groupPivot(after, 'g', 1500, NO_RECTS, FRAME)).toEqual([50, 50]);
  });

  it('is the frame’s centre with no member on the picture', () => {
    expect(groupPivot(pivoted(), 'g', 5000, NO_RECTS, FRAME)).toEqual([960, 540]);
    const disabled = pivoted();
    disabled.groups[0] = videoGroup('g', { disabled: true });
    expect(groupPivot(disabled, 'g', 700, NO_RECTS, FRAME)).toEqual([960, 540]);
  });

  it('leaves out disabled tracks and clips, but not hidden ones', () => {
    expect(groupPivot(pivoted({ disabled: true }), 'g', 700, NO_RECTS, FRAME)).toEqual([1100, 650]);
    const clip = pivoted();
    clip.video[1]!.clips[0]!.disabled = true;
    expect(groupPivot(clip, 'g', 700, NO_RECTS, FRAME)).toEqual([1100, 650]);
    expect(groupPivot(pivoted({ hidden: true }), 'g', 700, NO_RECTS, FRAME)).toEqual([650, 400]);
    const hiddenGroup = pivoted();
    hiddenGroup.groups[0] = videoGroup('g', { hidden: true });
    expect(groupPivot(hiddenGroup, 'g', 700, NO_RECTS, FRAME)).toEqual([650, 400]);
  });

  it('takes the members’ own position and scale, not their rotation, crop or opacity', () => {
    const value = pivoted();
    const own = value.video[1]!.clips[0]!.transform;
    own.position = { value: [10, 20], keys: [] };
    own.scale = { value: 2, keys: [] };
    own.rotation = { value: 45, keys: [] };
    own.opacity = { value: 0, keys: [] };
    own.crop = { value: [0.4, 0.4, 0.4, 0.4], keys: [] };
    // Centre (270, 210), half size (320, 180).
    expect(groupPivot(value, 'g', 100, NO_RECTS, FRAME)).toEqual([270, 210]);
    // Keyed: read at the clip's own time.
    own.position = {
      value: [0, 0],
      keys: [
        { id: 'a', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
        { id: 'b', at: 200, value: [100, 0], curve: 'hold' },
      ],
    };
    expect(groupPivot(value, 'g', 100, NO_RECTS, FRAME)).toEqual([310, 190]);
  });

  it('reads the boxes drawn of clips without a rect; cards and failure effects fill the frame', () => {
    const value = timeline({
      video: [
        videoTrack('a', [gameplay('p', 0, 0, 1000)], { group: 'g' }),
        videoTrack('b', [element('e', 'skinScore', 0, 1000)], { group: 'g' }),
      ],
      groups: [videoGroup('g')],
    });
    const rects = new Map([
      ['playfield', box(200, 100, 800, 600)],
      ['skinScore', box(1500, 0, 400, 100)],
    ]);
    expect(groupPivot(value, 'g', 10, rects, FRAME)).toEqual([1050, 350]);
    expect(() =>
      groupPivot(value, 'g', 10, new Map([['playfield', box(0, 0, 1, 1)]]), FRAME),
    ).toThrow(RangeError);
    const effect = timeline({
      video: [videoTrack('a', [fail('f', 0)], { group: 'g' })],
      groups: [videoGroup('g')],
    });
    expect(groupPivot(effect, 'g', 10, NO_RECTS, FRAME)).toEqual([960, 540]);
    const card = timeline({
      video: [videoTrack('a', [scene('s', 0, 2000)], { group: 'g' })],
      groups: [videoGroup('g')],
    });
    expect(groupPivot(card, 'g', 10, NO_RECTS, FRAME)).toEqual([960, 540]);
  });

  it('counts both clips of a transition’s window', () => {
    const left = gameplay('a', 0, 0, 1000, { transform: transform(box(0, 0, 100, 100)) });
    const right = gameplay('b', 1000, 5000, 6000, {
      transform: transform(box(1000, 0, 100, 100)),
      transitionIn: {
        kind: 'crossfade',
        durationMs: 400,
        align: 'center',
        fadeGameplaySound: false,
      },
    });
    const value = timeline({
      video: [videoTrack('v', [left, right], { group: 'g' })],
      groups: [videoGroup('g')],
    });
    expect(groupPivot(value, 'g', 700, NO_RECTS, FRAME)).toEqual([50, 50]);
    expect(groupPivot(value, 'g', 900, NO_RECTS, FRAME)).toEqual([550, 50]);
    expect(groupPivot(value, 'g', 1100, NO_RECTS, FRAME)).toEqual([550, 50]);
    expect(groupPivot(value, 'g', 1200, NO_RECTS, FRAME)).toEqual([1050, 50]);
    // A fade's window counts both too; a cut has none.
    right.transitionIn = {
      kind: 'fade',
      durationMs: 400,
      align: 'center',
      fadeGameplaySound: false,
    };
    expect(groupPivot(value, 'g', 900, NO_RECTS, FRAME)).toEqual([550, 50]);
    right.transitionIn = { kind: 'cut' };
    expect(groupPivot(value, 'g', 900, NO_RECTS, FRAME)).toEqual([50, 50]);
    // A disabled clip has no window.
    right.transitionIn = {
      kind: 'crossfade',
      durationMs: 400,
      align: 'center',
      fadeGameplaySound: false,
    };
    left.disabled = true;
    expect(groupPivot(value, 'g', 900, NO_RECTS, FRAME)).toEqual([960, 540]);
  });

  it('does not depend on the order of the tracks, the groups or the members', () => {
    const value = pivoted();
    const reordered = { ...value, video: [value.video[0]!, value.video[2]!, value.video[1]!] };
    const more = { ...value, groups: [videoGroup('other'), ...value.groups] };
    for (const t of [100, 700, 1200]) {
      const once = groupPivot(value, 'g', t, NO_RECTS, FRAME);
      expect(groupPivot(reordered, 'g', t, NO_RECTS, FRAME)).toEqual(once);
      expect(groupPivot(more, 'g', t, NO_RECTS, FRAME)).toEqual(once);
    }
  });

  it('refuses an unknown group and an audio group', () => {
    const value = pivoted();
    expect(() => groupPivot(value, 'nothing', 0, NO_RECTS, FRAME)).toThrow(RangeError);
    value.groups.push({
      id: 'h',
      kind: 'audio',
      name: 'H',
      collapsed: false,
      locked: false,
      muted: false,
      adjust: { volumeDb: { value: 0, keys: [] } },
    });
    expect(() => groupPivot(value, 'h', 0, NO_RECTS, FRAME)).toThrow(RangeError);
  });
});
