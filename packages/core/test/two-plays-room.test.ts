import { describe, expect, it } from 'vitest';
import type { EditTimeline, StoryboardClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { storyboardClip } from '../src/edit/media-clips.ts';
import { audioTrack, element, fail, playAudio, scene, videoTrack } from './edit-fixtures.ts';
import { clipOf } from './edit-ops-fixtures.ts';
import { fields, ofSecond, said, to, WHOLE } from './two-plays-fixtures.ts';
import type { Cut } from './two-plays-fixtures.ts';
import { problemWithPlays, shown } from './two-plays-random.ts';

const startOf = (value: EditTimeline, id: string): number => clipOf(value, id)!.start;

describe('two plays when little is left of a clip', () => {
  it('start with what is still shown', () => {
    const cuts: Cut[] = [
      [3000, 1000, 3000],
      [5000, 3000, 61_000],
    ];
    const fitted = fitTimelineToPlay(fields(cuts, cuts), to([2600, 61_000]));
    expect(said(fitted)).toEqual([
      'a1 2500: 2600-3100 off',
      'b1 3000: 3000-61000',
      'a2 2500: 2600-3100 off',
      'b2 3000: 3000-61000',
    ]);
  });

  it('turn off a clip of which too little comes after the start of the video', () => {
    const value = fields([[0, 1000, 61_000]], [[0, 1000, 61_000]]);
    value.audio = [audioTrack('sound', [playAudio('early', 0, 1200, 6500)])];
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(clipOf(fitted, 'early')).toMatchObject({
      inPoint: 6000,
      outPoint: 6500,
      disabled: true,
    });
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('keep the sound and HUD in step where no playfield is left', () => {
    const value = fields([[3000, 1000, 5000]], [[3000, 1000, 5000]]);
    value.audio = [audioTrack('sound', [playAudio('s', 3000, 1000, 61_000)])];
    value.video.push(
      videoTrack('hud', [element('h', 'score', 3000, 60_000, { replay: { inPoint: 1000 } })]),
    );
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    // The playfields ended at 5 s of the beatmap, where the video goes on now.
    expect(clipOf(fitted, 's')).toMatchObject({ start: 4000, inPoint: 6000 });
    expect(startOf(fitted, 'h')).toBe(4000);
  });

  it('take a storyboard along from what is left', () => {
    const cuts: Cut[] = [
      [3000, 1000, 3000],
      [6000, 4000, 61_000],
    ];
    const value = fields(cuts, cuts);
    const board = { id: 'board', ...storyboardClip(3000, 60_000, 1000, 0) } as StoryboardClip;
    value.video.unshift(videoTrack('back', [board]));
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(clipOf(fitted, 'b1')).toMatchObject({ start: 4000, inPoint: 6000 });
    expect(clipOf(fitted, 'board')).toMatchObject({ start: 3000, inPoint: 5000 });
  });

  it('end a failure effect with the play it is of', () => {
    const value = fields(
      [[3000, 1000, 61_000]],
      [
        [3000, 1000, 38_000],
        [40_000, 38_000, 40_000],
      ],
      [WHOLE, [1000, 40_000]],
    );
    value.video[1]!.clips.push(ofSecond(fail('f', 42_000)));
    const fitted = fitTimelineToPlay(value, to(WHOLE, [1000, 35_000]));
    expect(startOf(fitted, 'f')).toBe(37_000);
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('put a failure effect where the last piece began when nothing of that is left', () => {
    const value = fields(
      [[0, 1000, 61_000]],
      [
        [0, 1000, 30_000],
        [40_000, 41_000, 50_000],
      ],
      [WHOLE, [1000, 50_000]],
    );
    value.video[1]!.clips.push(ofSecond(fail('f', 49_000)));
    const fitted = fitTimelineToPlay(value, to(WHOLE, [1000, 35_000]));
    expect(startOf(fitted, 'f')).toBe(40_000);
  });
});

describe('two plays with a clip that is off', () => {
  it('do not go by it', () => {
    const value = fields([[3000, 1000, 61_000]], [[12_000, 10_000, 61_000]]);
    clipOf(value, 'a1')!.disabled = true;
    expect(said(fitTimelineToPlay(value, to([6000, 61_000])))).toEqual([
      'a1 8000: 6000-61000 off',
      'a2 12000: 10000-61000',
    ]);
  });

  it('takes it along', () => {
    const value = fields([[3000, 1000, 61_000]], [[3000, 1000, 61_000]]);
    clipOf(value, 'a1')!.disabled = true;
    expect(said(fitTimelineToPlay(value, to([6000, 61_000])))).toEqual([
      'a1 3000: 6000-61000 off',
      'a2 3000: 6000-61000',
    ]);
  });
});

describe('the tracks of two plays', () => {
  /** The second plays from its start again after 28 s, on the track of a clip of a later moment. */
  const again = () =>
    fields(
      [[3000, 36_000, 61_000]],
      [
        [8000, 30_000, 50_000],
        [28_000, 1000, 21_000],
      ],
    );

  it('cut a clip out of step that is off where the plays come up against it', () => {
    const value = again();
    clipOf(value, 'a2')!.disabled = true;
    expect(said(fitTimelineToPlay(value, to([1000, 51_000], WHOLE)))).toEqual([
      'a1 3000: 36000-51000',
      'a2 8000: 30000-40000 off',
      'b2 18000: 1000-21000',
    ]);
  });

  it('keep a clip out of step that is on, and what comes after it, where the other play ends sooner', () => {
    expect(said(fitTimelineToPlay(again(), to([1000, 51_000], WHOLE)))).toEqual([
      'a1 3000: 36000-51000',
      'a2 8000: 30000-50000',
      'b2 28000: 1000-21000',
    ]);
  });

  it('move a text on when a play grows over it', () => {
    const value = fields([[3000, 1000, 61_000]], [[3000, 1000, 30_000]], [WHOLE, [1000, 30_000]]);
    value.video[1]!.clips.push(element('text', 'text', 40_000, 2000));
    const fitted = fitTimelineToPlay(value, to(WHOLE));
    expect(said(fitted)).toEqual(['a1 3000: 1000-61000', 'a2 3000: 1000-61000']);
    expect(startOf(fitted, 'text')).toBe(63_000);
  });
});

describe('a title before the second play, on its track', () => {
  const titled = (at: number, duration: number) => {
    const extents = [WHOLE, [4000, 61_000]] as [typeof WHOLE, typeof WHOLE];
    const value = fields([[3000, 1000, 61_000]], [[6000, 4000, 61_000]], extents);
    value.video[1]!.clips.unshift(element('title', 'text', at, duration));
    return value;
  };

  it.each([
    ['is moved earlier', 3000, 2900, 3500, 2600, 2900],
    ['is shortened where there is no more room', 200, 5500, 3000, 0, 5000],
  ])('%s when that play starts sooner', (_, at, duration, from, start, left) => {
    const fitted = fitTimelineToPlay(titled(at, duration), to(WHOLE, [from, 61_000]));
    expect(clipOf(fitted, 'title')).toMatchObject({ start, duration: left });
    expect(problemWithPlays(fitted)).toBeNull();
  });

  /** The second play has a piece before the one that starts sooner, 2 s earlier in the video. */
  const twoPieces = (end: number) =>
    fields(
      [[15_000, 1000, 50_000]],
      [
        [0, 30_000, end],
        [17_000, 3000, 61_000],
      ],
      [
        [1000, 50_000],
        [3000, 61_000],
      ],
    );

  it('is not a failure effect, which keeps its length', () => {
    const value = twoPieces(44_000);
    value.video[1]!.clips.splice(1, 0, ofSecond(fail('f', 14_000)));
    const fitted = fitTimelineToPlay(value, to([1000, 50_000], WHOLE));
    expect(clipOf(fitted, 'f')).toMatchObject({ duration: 1500 });
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('is shortened between two pieces', () => {
    const value = twoPieces(40_000);
    value.video[1]!.clips.splice(1, 0, element('title', 'text', 10_000, 6900));
    const fitted = fitTimelineToPlay(value, to([1000, 50_000], WHOLE));
    expect(startOf(fitted, 'b2')).toBe(15_000);
    expect(clipOf(fitted, 'title')).toMatchObject({ start: 10_000, duration: 5000 });
  });

  it('makes room with the titles before it', () => {
    const value = titled(3000, 2900);
    value.video[1]!.clips.unshift(element('early', 'text', 1000, 2000));
    const fitted = fitTimelineToPlay(value, to(WHOLE, [3000, 61_000]));
    expect(clipOf(fitted, 'title')).toMatchObject({ start: 2100, duration: 2900 });
    expect(clipOf(fitted, 'early')).toMatchObject({ start: 100, duration: 2000 });
  });

  it('does not make room for one that is off', () => {
    const value = titled(1000, 2000);
    const off = { ...element('off', 'text', 3000, 2900), disabled: true };
    value.video[1]!.clips.splice(1, 0, off);
    const fitted = fitTimelineToPlay(value, to(WHOLE, [2000, 61_000]));
    expect(['a2', 'title', 'off'].map((id) => startOf(fitted, id))).toEqual([4000, 1000, 63_000]);
    expect(clipOf(fitted, 'title')).toMatchObject({ duration: 2000 });
  });

  it('goes elsewhere only when the shortest clip has no room', () => {
    const value = titled(0, 5900);
    const fitted = fitTimelineToPlay(value, to(WHOLE, [0, 61_000]));
    // The second play starts the video now, 3 s in.
    expect(startOf(fitted, 'a2')).toBe(3000);
    expect(clipOf(fitted, 'title')).toMatchObject({ start: 0, duration: 3000 });
    const none = fields([[0, 1000, 61_000]], [[3000, 4000, 61_000]], [WHOLE, [4000, 61_000]]);
    none.video[1]!.clips.unshift(element('title', 'text', 0, 3000));
    const moved = fitTimelineToPlay(none, to(WHOLE));
    expect(startOf(moved, 'a2')).toBe(0);
    expect(clipOf(moved, 'title')).toMatchObject({ start: 60_000, duration: 3000 });
  });
});

describe('a clip beside two plays', () => {
  it('stays after the play it came after when that grows over it', () => {
    const value = fields(
      [[10_000, 1000, 21_000]],
      [[10_000, 1000, 51_000]],
      [
        [1000, 21_000],
        [1000, 51_000],
      ],
    );
    value.video[0]!.clips.push(element('text', 'text', 31_000, 2000));
    const fitted = fitTimelineToPlay(value, to([1000, 51_000]));
    // There is room for it at 8 s, too, which is nearer.
    expect(startOf(fitted, 'text')).toBe(60_000);
  });

  it('that is off goes with the nearest block in step with it', () => {
    const cuts: Cut[] = [
      [0, 1000, 11_000],
      [20_000, 21_000, 61_000],
    ];
    const value = fields(cuts, cuts);
    value.audio = [
      audioTrack('sound', [
        { ...playAudio('near', 11_000, 12_000, 13_000), disabled: true },
        { ...playAudio('off', 18_000, 19_000, 20_000), disabled: true },
      ]),
    ];
    const fitted = fitTimelineToPlay(value, to(WHOLE, WHOLE, 2));
    // 1 s of the beatmap after the first block, and 2 s before the second, as they were.
    expect(['near', 'off', 'b1'].map((id) => startOf(fitted, id))).toEqual([5500, 14_000, 15_000]);
  });

  it('is in no block that it only shares the distance of', () => {
    const cuts: Cut[] = [
      [0, 1000, 11_000],
      [20_000, 21_000, 61_000],
    ];
    const fitted = fitTimelineToPlay(fields(cuts, cuts), to(WHOLE, WHOLE, 2));
    // The 10 s between the blocks stay 10 s at twice the rate.
    expect(['a1', 'b1', 'b2'].map((id) => startOf(fitted, id))).toEqual([0, 15_000, 15_000]);
  });

  it('goes with its own block where it runs on under the next', () => {
    const cuts: Cut[] = [
      [0, 1000, 11_000],
      [20_000, 31_000, 61_000],
    ];
    const value = fields(cuts, cuts);
    value.video.push(
      videoTrack('hud', [element('h', 'score', 0, 22_000, { replay: { inPoint: 1000 } })]),
    );
    const fitted = fitTimelineToPlay(value, to(WHOLE, WHOLE, 2));
    expect(['h', 'b1'].map((id) => startOf(fitted, id))).toEqual([0, 15_000]);
  });
});

describe('two clips of a track', () => {
  it('that grow into one gap do not lie on each other', () => {
    const value = fields(
      [[0, 1000, 61_000]],
      [
        [0, 30_000, 50_000],
        [26_000, 5000, 20_000],
      ],
      [WHOLE, [5000, 50_000]],
    );
    const fitted = fitTimelineToPlay(value, to(WHOLE));
    expect(said(fitted).slice(1)).toEqual(['a2 0: 30000-56000', 'b2 26000: 5000-20000']);
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('beside a play that grows go on in their order, but what is off last', () => {
    const value = fields([[3000, 1000, 61_000]], [[3000, 1000, 30_000]], [WHOLE, [1000, 30_000]]);
    value.video[1]!.clips.push(
      { ...element('off', 'text', 40_000, 2000), disabled: true },
      element('text', 'text', 42_000, 2000),
    );
    const fitted = fitTimelineToPlay(value, to(WHOLE));
    expect(['text', 'off'].map((id) => startOf(fitted, id))).toEqual([63_000, 65_000]);
  });
});

describe('what sets the time of two plays', () => {
  it('is one play that goes on where the other ended, too', () => {
    const value = fields(
      [[3000, 1000, 20_000]],
      [[22_000, 20_000, 50_000]],
      [
        [1000, 20_000],
        [1000, 50_000],
      ],
    );
    expect(said(fitTimelineToPlay(value, to([1000, 30_000], [1000, 50_000])))).toEqual([
      'a1 3000: 1000-30000',
      'a2 22000: 20000-50000',
    ]);
  });

  it('is the longest stretch in step, not a piece before it that is out of step', () => {
    const value = fields(
      [
        [2900, 1000, 5000],
        [7000, 5000, 61_000],
      ],
      [[3000, 1000, 61_000]],
    );
    value.video.push(videoTrack('cards', [scene('card', 63_000, 5000)]));
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(startOf(fitted, 'a2')).toBe(3000);
    expect(startOf(fitted, 'card')).toBe(58_000);
  });

  it('is one for playfields with a gap between them under a sound that runs through', () => {
    const cuts: Cut[] = [
      [0, 1000, 11_000],
      [12_000, 13_000, 61_000],
    ];
    const value = fields(cuts, cuts);
    value.audio = [audioTrack('sound', [playAudio('late', 200, 1000, 61_000)])];
    const fitted = fitTimelineToPlay(value, to(WHOLE, WHOLE, 2));
    expect(['a1', 'b1', 'b2', 'late'].map((id) => startOf(fitted, id))).toEqual([
      0, 6000, 6000, 100,
    ]);
  });

  it('holds for a sound and its HUD together when only the sound lies on a playfield', () => {
    const value = fields([[0, 1000, 11_000]], [[0, 1000, 11_000]]);
    value.audio = [audioTrack('sound', [playAudio('s', 0, 1200, 31_200)])];
    value.video.push(
      videoTrack('hud', [element('h', 'score', 20_000, 10_000, { replay: { inPoint: 21_200 } })]),
    );
    const fitted = fitTimelineToPlay(value, to(WHOLE, WHOLE, 2));
    const origins = shown(fitted).filter(({ id }) => ['s', 'h'].includes(id));
    expect(origins.map(({ origin }) => origin)).toEqual([1200, 1200]);
  });
});
