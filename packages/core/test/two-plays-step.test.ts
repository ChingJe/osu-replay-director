import { describe, expect, it } from 'vitest';
import type { EditTimeline, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay, fitTimelineToPlayWithMap } from '../src/edit/fit-play.ts';
import { onePlay } from '../src/edit/plays.ts';
import type { PlaysFacts } from '../src/edit/plays.ts';
import { random } from '../../../test-support/random.ts';
import {
  audioTrack,
  element,
  facts,
  gameplay,
  playAudio,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { clipOf } from './edit-ops-fixtures.ts';
import {
  brokenPromises,
  playfieldsInStep,
  problemWithPlays,
  randomRound,
  shown,
} from './two-plays-random.ts';
import { ofSecond, second, twoPlays } from './two-plays-fixtures.ts';

/** Start in the video, then the beatmap range. */
type Cut = readonly [start: number, inPoint: number, outPoint: number];
type Range = readonly [start: number, end: number];

const WHOLE: Range = [1000, 61_000];

/** The playfields of two plays: `a1`, `b1`… of the first, `a2`, `b2`… of the second. */
function fields(first: readonly Cut[], other: readonly Cut[], extents = [WHOLE, WHOLE]) {
  const [own, others] = extents as [Range, Range];
  return timeline({
    playExtent: { start: own[0], end: own[1] },
    others: second(...others),
    video: [
      videoTrack(
        'one',
        first.map((cut, n) => gameplay(`${'abcd'[n]}1`, ...cut)),
      ),
      videoTrack(
        'two',
        other.map((cut, n) => ofSecond(gameplay(`${'abcd'[n]}2`, ...cut))),
      ),
    ],
  });
}

const to = (first: Range, other: Range = first, clockRate = 1): PlaysFacts =>
  twoPlays(
    facts({ start: first[0], end: first[1], clockRate }),
    facts({ start: other[0], end: other[1], clockRate }),
  );

/** `id start: from-to`, `off` after what is off, for every playfield. */
const said = (value: EditTimeline): string[] =>
  value.video.flatMap((track) =>
    (track.clips.filter(({ kind }) => kind === 'playfield') as PlayfieldClip[]).map((clip) => {
      const range = `${Math.round(clip.inPoint)}-${Math.round(clip.outPoint)}`;
      return `${clip.id} ${Math.round(clip.start)}: ${range}${clip.disabled ? ' off' : ''}`;
    }),
  );

const startOf = (value: EditTimeline, id: string): number => clipOf(value, id)!.start;

describe('two plays stay in step', () => {
  it('when the second is cut inside what goes', () => {
    const value = fields(
      [[3000, 1000, 61_000]],
      [
        [3000, 1000, 4000],
        [6000, 4000, 61_000],
      ],
    );
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(said(fitted)).toEqual([
      'a1 3000: 6000-61000',
      'a2 2500: 6000-6500 off',
      'b2 3000: 6000-61000',
    ]);
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('when a piece that is off has no room beside the others', () => {
    const value = fields(
      [[0, 1000, 61_000]],
      [
        [0, 1000, 4000],
        [3000, 4000, 61_000],
      ],
    );
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(said(fitted)).toEqual([
      'a1 0: 6000-61000',
      'b2 0: 6000-61000',
      'a2 55000: 6000-6500 off',
    ]);
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('when they start at different moments and a sound is cut near its start', () => {
    const value = fields(
      [[3000, 7500, 61_000]],
      [[6000, 10_500, 61_000]],
      [
        [7500, 61_000],
        [10_500, 61_000],
      ],
    );
    value.video.reverse();
    value.video.push(
      videoTrack('hud', [
        element('h', 'score', 3000, 580, { replay: { inPoint: 7500 } }),
        element('i', 'score', 3580, 52_920, { replay: { inPoint: 8080 } }),
      ]),
    );
    value.audio = [
      audioTrack('sound', [playAudio('s', 3000, 7500, 8080), playAudio('t', 3580, 8080, 61_000)]),
    ];
    const fitted = fitTimelineToPlay(value, to([3000, 61_000], [6000, 61_000]));
    expect(new Set(shown(fitted).map(({ origin }) => origin))).toEqual(new Set([0]));
    expect(['a1', 'h', 's', 'a2'].map((id) => startOf(fitted, id))).toEqual([
      3000, 3000, 3000, 6000,
    ]);
  });

  it('when the start of one alone moves, either way', () => {
    const value = fields([[3000, 1000, 61_000]], [[3000, 1000, 61_000]]);
    const later = fitTimelineToPlay(value, to(WHOLE, [4000, 61_000]));
    expect(said(later)).toEqual(['a1 3000: 1000-61000', 'a2 6000: 4000-61000']);
    expect(fitTimelineToPlay(later, to(WHOLE))).toEqual(value);
    const sooner = fitTimelineToPlay(value, to(WHOLE, [0, 61_000]));
    expect(said(sooner)).toEqual(['a1 4000: 1000-61000', 'a2 3000: 0-61000']);
    expect(fitTimelineToPlay(sooner, to(WHOLE))).toEqual(value);
  });

  it('when a replay that lasts longer takes the place of the second and both starts move', () => {
    const early = [WHOLE, [1000, 6200]] as const;
    const value = fields([[3000, 1000, 61_000]], [[3000, 1000, 6200]], [...early]);
    const trimmed = fields([[3000, 1000, 61_000]], [[5000, 3000, 6200]], [...early]);
    for (const before of [value, trimmed]) {
      expect(said(fitTimelineToPlay(before, to([6000, 61_000])))).toEqual([
        'a1 3000: 6000-61000',
        'a2 3000: 6000-61000',
      ]);
    }
  });

  it('and the marks and what lies beside them show the same moment at a new rate and start', () => {
    const value = fields([[3000, 1000, 61_000]], [[3000, 1000, 61_000]]);
    value.video.push(
      videoTrack('over', [element('text', 'text', 33_000, 2000), scene('card', 63_000, 5000)]),
    );
    const { timeline: fitted, map } = fitTimelineToPlayWithMap(
      value,
      to([7000, 61_000], undefined, 1.5),
    );
    // Beatmap 31,000 is 24 s of the play after its new start, 16 s of the video.
    expect(map(33_000)).toBeCloseTo(19_000, 6);
    expect(startOf(fitted, 'text')).toBeCloseTo(19_000, 6);
    expect(startOf(fitted, 'card')).toBeCloseTo(39_000, 6);
  });

  it.each([
    ['fails later', 22_000],
    ['fails sooner', 18_000],
    ['passes', 61_000],
  ])('with the song, cut where the first play ended, when that play %s', (_, end) => {
    const value = fields(
      [[1000, 1000, 20_000]],
      [[1000, 1000, 50_000]],
      [
        [1000, 20_000],
        [1000, 50_000],
      ],
    );
    value.audio = [
      audioTrack('sound', [
        playAudio('s', 1000, 1000, 20_000),
        playAudio('t', 20_000, 20_000, 50_000),
      ]),
    ];
    const fitted = fitTimelineToPlay(value, to([1000, end], [1000, 50_000]));
    expect(said(fitted)).toEqual([`a1 1000: 1000-${end}`, 'a2 1000: 1000-50000']);
    expect(new Set(shown(fitted).map(({ origin }) => origin))).toEqual(new Set([0]));
    const [s, t] = fitted.audio[0]!.clips as { inPoint: number; outPoint: number }[];
    expect(s!.outPoint).toBe(t!.inPoint);
    expect(t!.outPoint).toBeGreaterThanOrEqual(48_000);
  });

  it('on one track, where a play that lasts longer takes only the room it has', () => {
    const value = fields(
      [[3000, 1000, 20_000]],
      [[3000, 1000, 50_000]],
      [
        [1000, 20_000],
        [1000, 50_000],
      ],
    );
    value.video[0]!.clips.push(ofSecond(gameplay('b2', 22_000, 20_000, 50_000)));
    const fitted = fitTimelineToPlay(value, to([6000, 30_000], [6000, 50_000]));
    expect(said(fitted)).toEqual([
      'a1 3000: 6000-20000',
      'b2 17000: 20000-50000',
      'a2 3000: 6000-50000',
    ]);
  });

  it('through random cuts, whatever is off, and whatever changes', () => {
    const problems: string[] = [];
    const next = random(536);
    let together = 0;
    for (let round = 0; round < 600; round++) {
      const { value, now } = randomRound(next);
      if (playfieldsInStep(shown(value))) together++;
      problems.push(...brokenPromises(value, now).map((problem) => `round ${round}: ${problem}`));
    }
    expect(problems.slice(0, 5)).toEqual([]);
    expect(together).toBeGreaterThan(300);
  });
});

describe('a clip put out of step on purpose', () => {
  it('keeps its distance while the plays move', () => {
    const value = fields(
      [[3000, 1000, 61_000]],
      [
        [3000, 1000, 21_000],
        [40_000, 21_000, 41_000],
      ],
    );
    value.audio = [audioTrack('sound', [ofSecond(playAudio('late', 3200, 1000, 21_000))])];
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(said(fitted)).toEqual([
      'a1 3000: 6000-61000',
      'a2 3000: 6000-21000',
      'b2 35000: 21000-41000',
    ]);
    expect(clipOf(fitted, 'late')).toMatchObject({ start: 3200, inPoint: 6000 });
  });

  it('keeps it to the playfield it lies on, not to clips elsewhere that it is in step with', () => {
    // The playfields leave out 500 ms at 11 s of the video, and the sound does not.
    const cuts: Cut[] = [
      [1000, 1000, 11_000],
      [12_000, 12_500, 61_000],
    ];
    const value = fields(cuts, cuts);
    value.audio = [
      audioTrack('sound', [
        playAudio('s', 1000, 1000, 12_000),
        playAudio('t', 12_000, 12_000, 61_000),
      ]),
    ];
    const fitted = fitTimelineToPlay(value, to(WHOLE, WHOLE, 2));
    expect(said(fitted).slice(0, 2)).toEqual(['a1 1000: 1000-11000', 'b1 7000: 12500-61000']);
    // 500 ms of the beatmap before the playfield, as it was.
    expect(clipOf(fitted, 't')).toMatchObject({ start: 7000, inPoint: 12_000 });
    expect(startOf(fitted, 's')).toBe(1000);
  });

  it('loses what would come before the video', () => {
    const value = fields([[0, 1000, 61_000]], [[0, 1000, 61_000]]);
    value.audio = [audioTrack('sound', [playAudio('early', 0, 1200, 21_000)])];
    const fitted = fitTimelineToPlay(value, to([6000, 61_000]));
    expect(clipOf(fitted, 'early')).toMatchObject({ start: 0, inPoint: 6200, outPoint: 21_000 });
  });
});

describe('two plays beside one', () => {
  it('fits two equal plays, cut alike, as it does one', () => {
    const cuts: Cut[] = [
      [3000, 1000, 9000],
      [11_000, 20_000, 40_000],
      [35_000, 40_000, 61_000],
    ];
    const both = fields(cuts, cuts);
    const beside = () =>
      videoTrack('over', [
        element('t', 'text', 5000, 1000),
        element('u', 'text', 32_000, 2000),
        scene('card', 56_000, 5000),
      ]);
    both.video.push(beside());
    const one = structuredClone(both);
    delete one.others;
    one.video.splice(1, 1);
    for (const [range, rate] of [
      [[3000, 61_000], 1],
      [[0, 55_000], 1],
      [[3000, 58_000], 1.5],
    ] as const) {
      const now = facts({ start: range[0], end: range[1], clockRate: rate });
      const alone = fitTimelineToPlayWithMap(one, onePlay(now));
      const pair = fitTimelineToPlayWithMap(both, twoPlays(now, now));
      const starts = (value: EditTimeline) =>
        ['a1', 'b1', 'c1', 't', 'u', 'card'].map((id) => startOf(value, id).toFixed(6));
      expect(starts(pair.timeline)).toEqual(starts(alone.timeline));
      for (const t of [0, 8000, 34_000, 57_000]) expect(pair.map(t)).toBeCloseTo(alone.map(t), 6);
    }
  });
});
