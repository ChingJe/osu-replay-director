/** The elements over and under the play of a vertical video go to the edges a platform leaves free. */
import { describe, expect, it } from 'vitest';
import { boundsOverClip } from '../src/edit/clip-bounds.ts';
import type { Bounds } from '../src/edit/clip-bounds.ts';
import type { CoveredArea } from '../src/edit/covered-sides.ts';
import { edgesPlan, edgesRefusal } from '../src/edit/edges-plan.ts';
import type {
  EditTimeline,
  ElementClip,
  ElementClipType,
  Vec2,
  VideoTrack,
} from '../src/edit/edit-timeline.ts';
import type { EditContext } from '../src/edit/ops/timeline-edit.ts';
import { cropOfWholeFrame } from '../src/edit/vertical-crop.ts';
import { HORIZONTAL_PLAYFIELD, middleRect } from '../src/edit/vertical-frame.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { element, gameplay, scene, timeline, transform, videoTrack } from './edit-fixtures.ts';
import { CTX, clipOf, ok, refused } from './edit-ops-fixtures.ts';

/** Free: 200 to 1600 down, 60 to 960 across. */
const COVERED: CoveredArea = { top: 200, bottom: 320, left: 60, right: 120 };
const PLAY = { x: 80, y: 446, width: 920, height: 690 };
const LENGTH = 20_000;

/** An element from `top` to `bottom`, clear of the covered sides unless `more` says otherwise. */
function box(
  id: string,
  top: number,
  bottom: number,
  more: Partial<ElementClip> & { type?: ElementClipType; x?: number; width?: number } = {},
): ElementClip {
  const { type = 'text', x = 100, width = 300, ...extra } = more;
  const rect = { x, y: top, width, height: bottom - top };
  return element(id, type, 0, LENGTH, { transform: transform(rect), ...extra });
}

const play = (id = 'play', start = 0, rect = PLAY) =>
  gameplay(id, start, 1000, 21_000, { transform: transform(rect) });

/** A vertical video of the play and each clip of `clips` on a track of its own. */
function video(
  clips: readonly ElementClip[],
  tracks: Readonly<Record<string, Partial<VideoTrack>>> = {},
): EditTimeline {
  return {
    ...timeline({
      video: [
        videoTrack('main', [play()]),
        ...clips.map((clip) => videoTrack(`t-${clip.id}`, [clip], tracks[clip.id])),
      ],
    }),
    shape: 'vertical',
  };
}

const press = (before: EditTimeline, covered = COVERED, context: EditContext = CTX) =>
  ok(before, { op: 'moveToEdges', covered }, context).timeline;
const planOf = (before: EditTimeline, covered = COVERED) =>
  edgesPlan(before, covered, CTX.resolvedRects);
const reasonOf = (before: EditTimeline, covered = COVERED) =>
  refused(before, { op: 'moveToEdges', covered });

function drawn(of: EditTimeline, id: string): Bounds {
  const clip = clipOf(of, id) as ElementClip;
  return boundsOverClip(clip.transform, clip.transform.rect!, clip.duration);
}
const rows = (of: EditTimeline, ...ids: string[]): [number, number][] =>
  ids.map((id) => {
    const { top, bottom } = drawn(of, id);
    return [top, bottom];
  });

describe('moving the elements to the edges', () => {
  it('takes each side as one to its line, the distances and the sizes kept', () => {
    const before = video([
      box('song', 260, 340),
      box('health', 360, 400),
      box('error', 1200, 1300),
      box('combo', 1340, 1500),
    ]);
    const after = press(before);
    expect(rows(after, 'song', 'health')).toEqual([
      [200, 280],
      [300, 340],
    ]);
    expect(rows(after, 'error', 'combo')).toEqual([
      [1300, 1400],
      [1440, 1600],
    ]);
    const song = clipOf(after, 'song') as ElementClip;
    expect(song.transform).toEqual({
      ...(clipOf(before, 'song') as ElementClip).transform,
      position: { value: [0, -60], keys: [] },
    });
  });

  it('brings what a platform covers in to its line', () => {
    const after = press(video([box('song', 100, 180), box('health', 210, 250)]));
    expect(rows(after, 'song', 'health')).toEqual([
      [200, 280],
      [310, 350],
    ]);
  });

  it('is one step that is done: a second press has nothing to move', () => {
    const after = press(video([box('song', 260, 340), box('combo', 1340, 1500)]));
    expect(reasonOf(after)).toBe('Already at the edges');
    expect(reasonOf(video([]))).toBe('Already at the edges');
  });

  it('leaves what is over the play, cards, pictures, videos and the skip button', () => {
    const picture = { styleId: 'builtin:image.plain', options: {} };
    const before = video([
      box('song', 260, 340),
      box('over', 400, 500),
      box('logo', 20, 80, { type: 'image', ...picture }),
      box('camera', 1700, 1800, { type: 'video' }),
      box('skip', 1500, 1920, { type: 'skip', x: 700, width: 380 }),
    ]);
    before.video.push(videoTrack('cards', [scene('card', 0, 5000)]));
    expect(planOf(before)).toEqual({
      moves: new Map([['song', -60]]),
      stays: [],
      locked: [],
      beside: [],
      tooTall: { above: null, below: null },
    });
  });

  it('counts the whole video, not one moment of it', () => {
    const before = video([box('song', 260, 340), box('late', 230, 250)]);
    const late = clipOf(before, 'late') as ElementClip;
    Object.assign(late, { start: 15_000, duration: 2000 });
    expect(rows(press(before), 'late', 'song')).toEqual([
      [200, 220],
      [230, 310],
    ]);
  });

  it('goes by the box as drawn: moved, scaled and turned', () => {
    const scaled = box('scaled', 1300, 1400);
    scaled.transform.scale.value = 2;
    scaled.transform.position.value = [0, 20];
    const turned = box('turned', 250, 290, { width: 100 });
    turned.transform.rotation.value = 90;
    const after = press(video([scaled, turned]));
    expect(rows(after, 'scaled')).toEqual([[1400, 1600]]);
    const { top, bottom } = drawn(after, 'turned');
    expect([top, bottom]).toEqual([expect.closeTo(200, 6), expect.closeTo(300, 6)]);
  });

  it('moves every keyframe alike, by all the places the element goes to', () => {
    const moving = box('moving', 260, 300);
    const at = (id: string, ms: number, value: Vec2) => ({
      id,
      at: ms,
      value,
      curve: [0, 0, 1, 1] as [number, number, number, number],
    });
    moving.transform.position.keys = [at('k1', 0, [0, 100]), at('k2', 1000, [5, -20])];
    const after = clipOf(press(video([moving])), 'moving') as ElementClip;
    expect(after.transform.position).toEqual({
      value: [0, -40],
      keys: [at('k1', 0, [0, 60]), at('k2', 1000, [5, -60])],
    });
  });

  it('uses the box its style gives an element without one', () => {
    const bare = element('bare', 'text', 0, LENGTH);
    const context = {
      ...CTX,
      resolvedRects: new Map([
        ...CTX.resolvedRects,
        [lookKey(bare), { x: 100, y: 300, width: 200, height: 50 }],
      ]),
    };
    const after = clipOf(press(video([bare]), COVERED, context), 'bare') as ElementClip;
    expect(after.transform).toMatchObject({ rect: null, position: { value: [0, -100] } });
  });
});

describe('what does not fit', () => {
  const below = [box('error', 1200, 1300), box('combo', 1340, 1560)];

  it('goes along when there is room, though it was wholly covered', () => {
    const after = press(video([box('combo', 1400, 1560), box('strain', 1620, 1700)]));
    expect(rows(after, 'combo', 'strain')).toEqual([
      [1300, 1460],
      [1520, 1600],
    ]);
  });

  it('is left in the covered part from the outermost, until the rest fits', () => {
    const before = video([...below, box('strain', 1660, 1720), box('count', 1740, 1800)]);
    const plan = planOf(before);
    expect(plan.stays).toEqual(['strain', 'count']);
    expect(plan.tooTall).toEqual({ above: null, below: null });
    const after = press(before);
    expect(rows(after, 'error', 'combo', 'strain', 'count')).toEqual([
      [1240, 1340],
      [1380, 1600],
      [1660, 1720],
      [1740, 1800],
    ]);
  });

  it('is left there by a second press too, though the others made room for it', () => {
    const before = video([...below, box('strain', 1610, 1690)]);
    const after = press(before);
    expect(rows(after, 'error', 'strain')).toEqual([
      [1240, 1340],
      [1610, 1690],
    ]);
    expect(reasonOf(after)).toBe('Already at the edges');
  });

  it('stops at the play, and says by how much it is too tall', () => {
    const before = video([box('error', 1200, 1300), box('combo', 1340, 1700)]);
    expect(planOf(before)).toMatchObject({
      stays: [],
      tooTall: { above: null, below: { by: 36, clips: ['combo', 'error'], touching: [] } },
    });
    const after = press(before);
    expect(rows(after, 'error', 'combo')).toEqual([
      [1136, 1236],
      [1276, 1636],
    ]);
    expect(reasonOf(after)).toBe('No room: the elements already touch the gameplay');
  });

  it('stops where it is when it is over the play already', () => {
    const before = video([box('error', 1100, 1300), box('combo', 1340, 1700)]);
    expect(planOf(before).tooTall.below).toMatchObject({ touching: ['error'] });
    expect(planOf(before).moves.size).toBe(0);
  });

  it('stays together when all of it is covered and none of it fits', () => {
    const covered = { ...COVERED, top: 430 };
    const before = video([box('song', 210, 300), box('health', 310, 400)]);
    expect(planOf(before, covered)).toMatchObject({
      stays: [],
      tooTall: { above: { by: 174 }, below: null },
    });
    expect(rows(press(before, covered), 'song', 'health')).toEqual([
      [256, 346],
      [356, 446],
    ]);
  });
});

describe('what is left alone or only told', () => {
  it('is an element on a locked track, which does not count', () => {
    const before = video([box('song', 260, 340), box('locked', 210, 240)], {
      locked: { locked: true },
    });
    expect(planOf(before).locked).toEqual(['locked']);
    expect(rows(press(before), 'song', 'locked')).toEqual([
      [200, 280],
      [210, 240],
    ]);
  });

  it('is not named for the sides too when it is locked or off', () => {
    const before = video(
      [
        box('locked', 1200, 1300, { x: 50 }),
        box('off', 1200, 1300, { x: 50, disabled: true }),
        box('hidden', 1200, 1300, { x: 50 }),
      ],
      { locked: { locked: true }, hidden: { disabled: true } },
    );
    expect(planOf(before)).toMatchObject({ locked: ['locked'], beside: [] });
  });

  it('is not one that is off: it goes along, and does not count', () => {
    const before = video(
      [box('song', 260, 340), box('off', 210, 240, { disabled: true }), box('hidden', 205, 215)],
      { hidden: { disabled: true } },
    );
    expect(rows(press(before), 'song', 'off', 'hidden')).toEqual([
      [200, 280],
      [150, 180],
      [145, 155],
    ]);
  });

  it('are the sides, told of what is above the play and below it', () => {
    const before = video([
      box('song', 260, 340, { x: 0, width: 1080 }),
      box('high', 350, 400, { x: 50 }),
      box('left', 1200, 1300, { x: 50 }),
      box('right', 1200, 1300, { x: 700 }),
      box('between', 1320, 1400, { x: 60, width: 900 }),
    ]);
    expect(planOf(before).beside).toEqual(['high', 'left', 'right']);
    expect((clipOf(press(before), 'left') as ElementClip).transform.position.value[0]).toBe(0);
  });
});

describe('the block of the buttons', () => {
  const WITH_BUTTONS: CoveredArea = {
    ...COVERED,
    right: 60,
    buttons: { left: 900, top: 1300, bottom: 1880 },
  };
  /** Beside an element that ends at the line already, so that nothing moves. */
  const told = (top: number, bottom: number, x: number, width: number) =>
    planOf(video([box('there', 1500, 1600), box('it', top, bottom, { x, width })]), WITH_BUTTONS)
      .beside;

  it('is told of at its own height only, and exactly from its edges', () => {
    expect(told(1150, 1300, 700, 320)).toEqual([]);
    expect(told(1150, 1301, 700, 320)).toEqual(['it']);
    expect(told(1400, 1500, 700, 200)).toEqual([]);
    expect(told(1400, 1500, 700, 201)).toEqual(['it']);
    expect(told(1150, 1300, 700, 321)).toEqual(['it']);
  });

  it('may hold an element on purpose, which is wholly in it', () => {
    expect(told(1300, 1600, 900, 180)).toEqual([]);
    expect(told(1299, 1600, 900, 100)).toEqual(['it']);
    expect(told(1300, 1600, 899, 100)).toEqual(['it']);
  });

  it('is not a side that an element touches the edge of the frame at, on purpose', () => {
    const over = (left: number, right: number) => told(1150, 1250, left, right - left);
    expect(over(1, 500)).toEqual(['it']);
    expect(over(0, 500)).toEqual([]);
    expect(over(-20, 500)).toEqual([]);
    expect(over(500, 1079)).toEqual(['it']);
    expect(over(500, 1080)).toEqual([]);
    expect(over(500, 1100)).toEqual([]);
    expect(over(0, 1080)).toEqual([]);
    expect(over(0, 1079)).toEqual(['it']);
    expect(over(1, 1080)).toEqual(['it']);
  });

  it('counts for an element that goes to the edge of the frame at its height', () => {
    expect(told(1400, 1500, 500, 580)).toEqual(['it']);
    expect(told(1400, 1500, 0, 1080)).toEqual(['it']);
    expect(told(1400, 1500, 0, 900)).toEqual([]);
  });

  it('has a lower edge, which an element among the buttons may stick out of', () => {
    const area = { ...WITH_BUTTONS, buttons: { left: 900, top: 1300, bottom: 1500 } };
    const besideTo = (bottom: number) =>
      planOf(
        video([box('there', 1500, 1600), box('it', 1400, bottom, { x: 900, width: 100 })]),
        area,
      ).beside;
    expect(besideTo(1500)).toEqual([]);
    expect(besideTo(1501)).toEqual(['it']);
  });

  it('is told of where the elements stand once they moved', () => {
    const lands = [box('combo', 1140, 1290, { x: 700, width: 300 })];
    expect(planOf(video(lands), WITH_BUTTONS)).toMatchObject({
      moves: new Map([['combo', 310]]),
      beside: ['combo'],
    });
    const leaves = [box('combo', 1200, 1310, { x: 700, width: 300 }), box('error', 1600, 1660)];
    expect(planOf(video(leaves), WITH_BUTTONS)).toMatchObject({
      moves: new Map([
        ['combo', -60],
        ['error', -60],
      ]),
      beside: [],
    });
  });

  it('is not told of twice for what stays in the covered bottom', () => {
    const before = video([
      box('combo', 1140, 1590),
      box('strain', 1640, 1800, { x: 100, width: 900 }),
    ]);
    expect(planOf(before, WITH_BUTTONS)).toMatchObject({ stays: ['strain'], beside: [] });
  });

  it('changes nothing of how far the elements go', () => {
    const before = video([box('song', 260, 340), box('combo', 1340, 1500, { width: 900 })]);
    const { buttons: _buttons, ...sides } = WITH_BUTTONS;
    expect(press(before, WITH_BUTTONS)).toEqual(press(before, sides));
  });
});

describe('the area of the play', () => {
  it('is that of every play shown: nothing is moved onto a later one', () => {
    const before = video([box('song', 260, 340), box('low', 1610, 1700)]);
    before.video.push(videoTrack('second', [play('later', 20_000, { ...PLAY, y: 900 })]));
    expect(planOf(before).moves.get('low')).toBe(-20);
    expect(rows(press(before), 'low')).toEqual([[1590, 1680]]);
    expect(reasonOf(press(before))).toBe('No room: the elements already touch the gameplay');
  });

  it('is not that of a play that is off', () => {
    const before = video([box('song', 260, 340), box('low', 1200, 1300)]);
    const low = { ...PLAY, y: 900 };
    before.video.push(videoTrack('t-off', [{ ...play('off', 20_000, low), disabled: true }]));
    before.video.push(videoTrack('t-hidden', [play('hidden', 40_000, low)], { disabled: true }));
    expect(rows(press(before), 'song', 'low')).toEqual([
      [200, 280],
      [1500, 1600],
    ]);
  });

  it('is the whole picture of a horizontal video made smaller, with what is in it', () => {
    const before = video([
      box('title', 300, 500),
      box('score', 660, 690),
      box('player', 1320, 1500),
    ]);
    const [clip] = before.video[0]!.clips;
    clip!.transform = {
      ...transform(middleRect(HORIZONTAL_PLAYFIELD)),
      crop: cropOfWholeFrame({ value: [0, 0, 0, 0], keys: [] }),
    };
    expect([...planOf(before).moves]).toEqual([
      ['title', -100],
      ['player', 100],
    ]);
    // The picture ends at 1263.75, so the player's lines have that much room and no more.
    expect(planOf(before, { ...COVERED, bottom: 480 }).tooTall.below?.by).toBe(4);
  });

  it('is nowhere without a play: nothing moves', () => {
    const before = video([box('song', 260, 340)]);
    before.video[0]!.clips = [];
    expect(edgesRefusal(planOf(before))).toBe('Already at the edges');
  });
});

it('is refused for a horizontal video', () => {
  const { shape: _shape, ...horizontal } = video([box('song', 260, 340)]);
  expect(reasonOf(horizontal)).toBe('Only a vertical video has covered areas');
});
