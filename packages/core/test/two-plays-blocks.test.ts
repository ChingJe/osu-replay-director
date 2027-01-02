import { describe, expect, it } from 'vitest';
import type { AudioClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { soundExtentOf } from '../src/edit/plays.ts';
import { random } from '../../../test-support/random.ts';
import { audioTrack, element, gameplay, playAudio, scene, videoTrack } from './edit-fixtures.ts';
import { clipOf } from './edit-ops-fixtures.ts';
import { fields, ofSecond, said, to } from './two-plays-fixtures.ts';
import {
  fieldsOnOthers,
  playfieldsInStep,
  problemWithPlays,
  randomRound,
  shown,
  songOffItsPlay,
} from './two-plays-random.ts';

const LONG = [1000, 50_000] as const;

/** `id start: from-to`, `off` after what is off, for every sound. */
const heard = (value: EditTimeline): string[] =>
  value.audio.flatMap(({ clips }) =>
    (clips as Extract<AudioClip, { part: 'play' }>[]).map(
      ({ id, start, inPoint, outPoint, disabled }) =>
        `${id} ${start}: ${inPoint}-${outPoint}${disabled ? ' off' : ''}`,
    ),
  );

describe('a block of two plays', () => {
  it('starts after the play that ends last, not after the last piece before it', () => {
    const value = fields(
      [[0, 1000, 20_000]],
      [
        [0, 1000, 20_000],
        [24_000, 25_000, 30_000],
        [29_000, 35_000, 50_000],
      ],
      [[1000, 20_000], LONG],
    );
    value.video[1]!.clips.splice(1, 0, {
      ...ofSecond(gameplay('off', 19_000, 20_000, 25_000)),
      disabled: true,
    });
    value.audio = [
      audioTrack('sound', [
        ofSecond(playAudio('s', 0, 1000, 30_000)),
        ofSecond(playAudio('t', 29_000, 35_000, 50_000)),
      ]),
    ];
    value.video.push(videoTrack('cards', [scene('card', 44_000, 5000)]));
    const fitted = fitTimelineToPlay(value, to(LONG));
    expect(playfieldsInStep(shown(fitted))).toBe(true);
    expect(said(fitted).at(-1)).toBe('c2 49000: 35000-50000');
    expect(clipOf(fitted, 'card')!.start).toBe(64_000);
  });

  /** A block of one playfield, `end` its end, with 10 s of sound; then one of both plays. */
  const soundRunsOn = (end: number) => {
    const value = fields(
      [[10_000, 20_000, 50_000]],
      [
        [0, 1000, end],
        [10_000, 20_000, 50_000],
      ],
      [LONG, LONG],
    );
    value.audio = [
      audioTrack('sound', [
        playAudio('s', 0, 1000, 11_000),
        playAudio('t', 10_000, 20_000, 22_000),
        playAudio('u', 12_000, 22_000, 50_000),
      ]),
    ];
    return value;
  };

  it('comes after the sound of the one before it on its track at a new rate', () => {
    const fitted = fitTimelineToPlay(soundRunsOn(4000), to(LONG, LONG, 0.5));
    expect(heard(fitted)).toEqual([
      's 0: 1000-11000',
      't 20000: 20000-22000',
      'u 24000: 22000-50000',
    ]);
    expect(said(fitted)).toEqual([
      'a1 20000: 20000-50000',
      'a2 0: 1000-4000',
      'b2 20000: 20000-50000',
    ]);
    expect(problemWithPlays(fitted)).toBeNull();
  });

  it('comes after the HUD of the one before it on its track when a play fails sooner', () => {
    const value = soundRunsOn(11_000);
    value.audio = [];
    value.video.push(
      videoTrack('hud', [
        element('h', 'score', 0, 10_000, { replay: { inPoint: 1000 } }),
        element('i', 'score', 10_000, 30_000, { replay: { inPoint: 20_000 } }),
      ]),
    );
    const fitted = fitTimelineToPlay(value, to(LONG, [1000, 5000]));
    expect(['a1', 'h', 'i'].map((id) => clipOf(fitted, id)!.start)).toEqual([10_000, 0, 10_000]);
    expect(clipOf(fitted, 'h')).toMatchObject({ duration: 10_000 });
  });

  it('comes after the song before it on any track, and starts under other sounds', () => {
    const onTwoTracks = (of: (clip: ReturnType<typeof playAudio>) => typeof clip) => {
      const value = soundRunsOn(4000);
      value.audio = [
        audioTrack('sound', [of(playAudio('s', 0, 1000, 11_000))]),
        audioTrack('other', [of(playAudio('t', 10_000, 20_000, 50_000))]),
      ];
      return heard(fitTimelineToPlay(value, to(LONG, LONG, 0.5)));
    };
    expect(onTwoTracks((clip) => clip)).toEqual(['s 0: 1000-11000', 't 20000: 20000-50000']);
    expect(onTwoTracks(ofSecond)).toEqual(['s 0: 1000-11000', 't 13000: 20000-50000']);
  });

  it('leaves the card after the play that ends last', () => {
    const value = fields(
      [[0, 1000, 20_000]],
      [
        [0, 1000, 20_000],
        [24_000, 25_000, 30_000],
      ],
      [[1000, 20_000], LONG],
    );
    value.audio = [audioTrack('sound', [ofSecond(playAudio('s', 0, 1000, 30_000))])];
    value.video.push(
      videoTrack('cards', [scene('card', 29_000, 5000)]),
      videoTrack('over', [element('text', 'text', 36_000, 2000)]),
    );
    const fitted = fitTimelineToPlay(value, to(LONG));
    expect(['card', 'text'].map((id) => clipOf(fitted, id)!.start)).toEqual([49_000, 56_000]);
  });

  it('keeps what comes after it as far from the end of the play that ended last', () => {
    const value = fields(
      [[0, 1000, 20_000]],
      [[100, 1000, 15_000]],
      [
        [1000, 20_000],
        [1000, 15_000],
      ],
    );
    value.video.push(videoTrack('over', [element('text', 'text', 22_000, 2000)]));
    const fitted = fitTimelineToPlay(value, to([1000, 18_000], [1000, 15_000]));
    expect(clipOf(fitted, 'text')!.start).toBe(20_000);
  });

  it('starts under a sound that ran past its start before, on a track of its own', () => {
    const value = soundRunsOn(4000);
    value.audio = [
      audioTrack('sound', [playAudio('s', 0, 1000, 13_000)]),
      audioTrack('other', [playAudio('t', 10_000, 20_000, 50_000)]),
    ];
    const fitted = fitTimelineToPlay(value, to(LONG, LONG, 0.5));
    expect(heard(fitted)).toEqual(['s 0: 1000-13000', 't 13000: 20000-50000']);
  });

  it('of which only a sound is left starts after the pictures before it', () => {
    const value = fields([[25_000, 31_000, 40_000]], [[0, 1000, 21_000]], [LONG, LONG]);
    value.audio = [audioTrack('sound', [ofSecond(playAudio('s', 25_000, 31_000, 50_000))])];
    const fitted = fitTimelineToPlay(value, to([1000, 30_000], LONG));
    expect(said(fitted)[0]).toMatch(/ off$/);
    expect(heard(fitted)).toEqual(['s 25000: 31000-50000']);
  });

  it('of which only a sound is left that led into its pictures still begins as long before them', () => {
    const value = fields([[20_000, 31_000, 40_000]], [[0, 1000, 11_000]], [LONG, LONG]);
    value.audio = [audioTrack('sound', [ofSecond(playAudio('s', 18_000, 29_000, 50_000))])];
    const fitted = fitTimelineToPlay(value, to([1000, 30_000], LONG));
    expect(heard(fitted)).toEqual(['s 18000: 29000-50000']);
  });

  describe('of plays set 100 ms apart', () => {
    it('keeps the pictures of one play that lie on those of the other of which nothing is left', () => {
      const value = fields(
        [
          [0, 1000, 20_000],
          [21_000, 30_000, 40_000],
        ],
        [
          [100, 1000, 20_000],
          [21_100, 30_000, 45_000],
        ],
        [
          [1000, 40_000],
          [1000, 45_000],
        ],
      );
      value.audio = [
        audioTrack('song', [
          playAudio('s', 0, 1000, 20_000),
          playAudio('t', 21_000, 30_000, 40_000),
        ]),
      ];
      const fitted = fitTimelineToPlay(value, to([1000, 40_000], [1000, 25_000]));
      expect(said(fitted)).toEqual([
        'a1 0: 1000-20000',
        'b1 21000: 30000-40000',
        'a2 100: 1000-20000',
        'b2 19100: 24500-25000 off',
      ]);
      expect(heard(fitted)).toEqual(['s 0: 1000-20000', 't 21000: 30000-40000']);
    });

    it('comes after the pictures of either, where the other ends sooner', () => {
      const value = fields(
        [
          [0, 1000, 20_000],
          [21_000, 30_000, 36_000],
          [31_200, 41_000, 50_000],
        ],
        [
          [100, 1000, 20_000],
          [21_100, 30_000, 40_000],
          [31_300, 41_000, 50_000],
        ],
        [
          [1000, 50_000],
          [1000, 50_000],
        ],
      );
      const fitted = fitTimelineToPlay(value, to([1000, 50_000], [1000, 33_000]));
      expect(said(fitted).slice(0, 3)).toEqual([
        'a1 0: 1000-20000',
        'b1 21000: 30000-36000',
        'c1 27100: 41000-50000',
      ]);
    });

    it('comes after the song of the block before, where the song outlasts its pictures', () => {
      const value = fields(
        [
          [100, 1000, 15_000],
          [21_100, 30_000, 45_000],
        ],
        [
          [0, 1000, 20_000],
          [21_000, 30_000, 50_000],
        ],
        [
          [1000, 45_000],
          [1000, 50_000],
        ],
      );
      value.audio = [
        audioTrack('song', [
          playAudio('s', 100, 1000, 20_000),
          playAudio('t', 21_100, 30_000, 45_000),
        ]),
      ];
      const fitted = fitTimelineToPlay(value, to([1000, 45_000], [25_000, 50_000]));
      expect(said(fitted)).toEqual([
        'a1 100: 1000-15000',
        'b1 19100: 30000-45000',
        'a2 18500: 25000-25500 off',
        'b2 19000: 30000-50000',
      ]);
      expect(heard(fitted)).toEqual(['s 100: 1000-20000', 't 19100: 30000-45000']);
    });

    it('lies on no block before it and keeps its song, through random cuts', () => {
      const problems: string[] = [];
      const next = random(4);
      for (let round = 0; round < 600; round++) {
        const { value, now } = randomRound(next, [100, 200, 300][round % 3]);
        const fitted = fitTimelineToPlay(value, now);
        const [before, after] = [shown(value), shown(fitted)];
        const rates = { from: value.clockRate, to: fitted.clockRate };
        const found = [
          ...songOffItsPlay(before, after, rates, soundExtentOf(fitted, 1)),
          ...fieldsOnOthers(before, after),
        ];
        problems.push(...found.map((problem) => `round ${round}: ${problem}`));
      }
      expect(problems).toEqual([]);
    });
  });

  it('starts with the earliest moment left, of whichever play', () => {
    const value = fields(
      [[0, 5000, 7000]],
      [[6000, 11_000, 31_000]],
      [
        [5000, 7000],
        [11_000, 31_000],
      ],
    );
    value.audio = [audioTrack('sound', [playAudio('s', 0, 5000, 31_000)])];
    const fitted = fitTimelineToPlay(value, to([13_000, 15_000], [11_000, 31_000]));
    expect(said(fitted)).toEqual(['a1 2000: 13000-15000', 'a2 0: 11000-31000']);
  });
});
