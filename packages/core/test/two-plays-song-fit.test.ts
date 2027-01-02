import { describe, expect, it } from 'vitest';
import type { AudioClip, EditTimeline, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { audioTrack, gameplay, playAudio, videoTrack } from './edit-fixtures.ts';
import { fields, ofSecond, to } from './two-plays-fixtures.ts';

type Range = readonly [number, number];
type Piece = readonly [start: number, inPoint: number, outPoint: number];

/** The song under two plays, both on screen from 0 s, after a fit: each track its pieces, `off` left out. */
function songAfter(
  was: readonly [Range, Range],
  now: readonly [Range, Range],
  tracks: readonly (readonly Piece[])[],
): Piece[][] {
  const [first, other] = was;
  const value = fields([[0, ...first]], [[0, ...other]], [first, other] as never);
  value.audio = tracks.map((pieces, index) =>
    audioTrack(
      `sound-${index}`,
      pieces.map((piece, n) => playAudio(`s${index}${n}`, ...piece)),
    ),
  );
  return fitTimelineToPlay(value, to(...now)).audio.map(piecesOn);
}

const piecesOn = ({ clips }: { readonly clips: readonly AudioClip[] }): Piece[] =>
  (clips as Extract<AudioClip, { part: 'play' }>[])
    .filter(({ disabled }) => !disabled)
    .map(({ start, inPoint, outPoint }) => [start, inPoint, outPoint]);

/** The pieces of the song that are heard, track by track; the second play's sound left out. */
const songsOf = (value: EditTimeline): Piece[] =>
  value.audio.filter(({ id }) => id !== 'second').flatMap(piecesOn);

describe('the song under two plays, fitted', () => {
  it('has no gap where it was cut inside the first play, which ends sooner', () => {
    const pieces: Piece[] = [
      [0, 1000, 22_000],
      [21_000, 22_000, 47_000],
    ];
    const second: Range = [1000, 47_000];
    expect(songAfter([[1000, 40_000], second], [[1000, 10_000], second], [pieces])).toEqual([
      pieces,
    ]);
  });

  it('is heard once where its pieces are on two tracks and the first play ends later', () => {
    const tracks: Piece[][] = [[[0, 1000, 20_000]], [[19_000, 20_000, 50_000]]];
    const second: Range = [1000, 50_000];
    expect(songAfter([[1000, 20_000], second], [[1000, 30_000], second], tracks)).toEqual(tracks);
  });

  it('goes on to the end of the second play when the first is no longer the longer', () => {
    const after = songAfter(
      [
        [1000, 50_000],
        [1000, 20_000],
      ],
      [
        [1000, 15_000],
        [1000, 40_000],
      ],
      [[[0, 1000, 50_000]]],
    );
    expect(after).toEqual([[[0, 1000, 40_000]]]);
  });

  it('stays ended where it ended before the plays', () => {
    const second: Range = [1000, 50_000];
    const pieces: Piece[] = [[0, 1000, 12_000]];
    for (const end of [10_000, 30_000]) {
      expect(songAfter([[1000, 20_000], second], [[1000, end], second], [pieces])).toEqual([
        pieces,
      ]);
    }
  });

  it('is heard once where the first play grows over a later piece that stays', () => {
    const value = fields(
      [[0, 1000, 20_000]],
      [
        [0, 1000, 20_000],
        [24_000, 25_000, 50_000],
      ],
      [
        [1000, 20_000],
        [1000, 50_000],
      ],
    );
    const pieces: Piece[] = [
      [0, 1000, 20_000],
      [24_000, 25_000, 50_000],
    ];
    value.audio = [
      ...pieces.map((piece, n) => audioTrack(`song-${n}`, [playAudio(`s${n}`, ...piece)])),
      audioTrack('second', [ofSecond(playAudio('t', 0, 1000, 50_000))]),
    ];
    expect(songsOf(fitTimelineToPlay(value, to([1000, 45_000], [1000, 50_000])))).toEqual([
      [0, 1000, 25_000],
      pieces[1],
    ]);
  });

  describe('beside a later piece on another track that a sound of the second play holds', () => {
    const LAST = 50_000;
    /** The first play and the first piece end at `end`; the later piece is from `next` on. */
    const pieces = (end: number, next: number) => {
      const value = fields(
        [[0, 1000, end]],
        [
          [0, 1000, end],
          [next - 1000, next, LAST],
        ],
        [
          [1000, end],
          [1000, LAST],
        ],
      );
      value.audio = [
        audioTrack('song-0', [playAudio('s', 0, 1000, end)]),
        audioTrack('song-1', [playAudio('t', next - 1000, next, LAST)]),
        audioTrack('second', [ofSecond(playAudio('u', 0, 1000, LAST))]),
      ];
      return value;
    };

    it.each([
      ['both plays', 4400, 4900, 4600],
      ['both plays of long pieces', 15_000, 18_000, 17_600],
    ])('is off where the start of %s leaves it too little', (_, end, next, start) => {
      const value = pieces(end, next);
      const fitted = fitTimelineToPlay(value, to([start, 40_000], [start, LAST]));
      // The later piece begins as long after the start of the video as it is after that of the plays.
      expect(songsOf(fitted)).toEqual([[next - start, next, LAST]]);
      expect(fitted.audio[0]!.clips).toMatchObject([
        { disabled: true, inPoint: start, outPoint: start + 500 },
      ]);
    });

    it('goes on to the next piece with the second play, the first being gone from it', () => {
      const fitted = fitTimelineToPlay(pieces(4400, 4900), to([4600, 40_000], [1000, LAST]));
      expect(songsOf(fitted)).toEqual([
        [0, 1000, 4900],
        [3900, 4900, LAST],
      ]);
    });

    it('ends where that begins when just enough is left', () => {
      const fitted = fitTimelineToPlay(pieces(4400, 4900), to([4400, 40_000], [4400, LAST]));
      expect(songsOf(fitted)).toEqual([
        [0, 4400, 4900],
        [500, 4900, LAST],
      ]);
    });

    it('ends where that begins in the video when it is set apart from the first', () => {
      const value = pieces(15_000, 18_000);
      value.audio[1]!.clips = [playAudio('t', 19_000, 18_000, 40_000)];
      const fitted = fitTimelineToPlay(value, to([1000, 40_000], [1000, LAST]));
      expect(songsOf(fitted)).toEqual([
        [0, 1000, 20_000],
        [19_000, 18_000, 40_000],
      ]);
    });

    it('goes on past a piece between them that is off', () => {
      const value = pieces(4000, 8000);
      value.audio.push(audioTrack('song-2', [playAudio('m', 4500, 5500, 6000)]));
      const fitted = fitTimelineToPlay(value, to([5700, 40_000], [5700, LAST]));
      expect(songsOf(fitted)).toEqual([
        [0, 5700, 8000],
        [2300, 8000, LAST],
      ]);
    });

    it('does not end at one that began before its end', () => {
      const value = pieces(15_000, 18_000);
      value.audio.push(audioTrack('song-2', [playAudio('m', 9000, 10_000, 14_000)]));
      const fitted = fitTimelineToPlay(value, to([1000, 40_000], [1000, LAST]));
      expect(songsOf(fitted)).toContainEqual([0, 1000, 18_000]);
    });
  });

  describe('with plays that begin apart', () => {
    const [EARLY, LATE]: Range[] = [
      [2240, 60_000],
      [3740, 60_000],
    ];
    const whole = (first: Range, second: Range, ...song: Piece[]): EditTimeline => {
      const from = Math.min(first[0], second[0]);
      const value = fields([[first[0] - from, ...first]], [[second[0] - from, ...second]], [
        first,
        second,
      ] as never);
      value.audio = [
        audioTrack(
          'song',
          song.map((piece, n) => playAudio(`s${n}`, ...piece)),
        ),
      ];
      return value;
    };

    it.each<[string, Range, Range]>([
      ['the first', LATE!, EARLY!],
      ['the second', EARLY!, LATE!],
    ])('begins with the first picture when %s begins later', (_, first, second) => {
      const together = whole(EARLY!, EARLY!, [0, 2240, 60_000]);
      const apart = fitTimelineToPlay(together, to(first, second));
      expect(apart).toEqual({ ...apart, audio: together.audio });
      expect(fitTimelineToPlay(apart, to(EARLY!, EARLY!))).toEqual(together);
      expect(songsOf(fitTimelineToPlay(apart, to(LATE!, LATE!)))).toEqual([[0, 3740, 60_000]]);
    });

    it('goes back with a play that begins earlier than both did', () => {
      const value = whole(LATE!, EARLY!, [0, 2240, 60_000]);
      const fitted = fitTimelineToPlay(value, to([1000, 60_000], EARLY));
      expect(songsOf(fitted)).toEqual([[0, 1000, 60_000]]);
      expect(fitted.video[1]!.clips[0]!.start).toBe(1240);
    });

    it('stays where it was made to begin after the pictures, whichever play grows', () => {
      const value = whole(LATE!, EARLY!, [1500, 3740, 60_000]);
      const fitted = fitTimelineToPlay(value, to([1000, 60_000], EARLY));
      expect(songsOf(fitted)).toEqual([[2740, 3740, 60_000]]);
    });

    it('stays where a cut of the pictures is', () => {
      const value = whole(LATE!, EARLY!, [1500, 3740, 60_000]);
      const [clip] = value.video[1]!.clips as [PlayfieldClip];
      value.video[1]!.clips = [
        { ...clip, outPoint: 3740 },
        { ...clip, id: 'b2', start: 1500, inPoint: 3740 },
      ];
      const fitted = fitTimelineToPlay(value, to([1000, 60_000], EARLY));
      expect(songsOf(fitted)).toEqual([[2740, 3740, 60_000]]);
    });

    it('begins with the pictures of a block that has the first play only', () => {
      const value = whole([1000, 60_000], [1000, 60_000]);
      value.video[0]!.clips = [gameplay('a1', 0, 1000, 60_000)];
      value.video[1]!.clips = [ofSecond(gameplay('a2', 70_000, 1000, 60_000))];
      value.audio = [
        audioTrack('song', [playAudio('s', 0, 1000, 60_000), playAudio('t', 70_000, 1000, 60_000)]),
      ];
      const fitted = fitTimelineToPlay(value, to([9000, 60_000], [1000, 60_000]));
      expect(songsOf(fitted)).toEqual([
        [0, 9000, 60_000],
        [62_000, 1000, 60_000],
      ]);
    });

    it('does not go back for a picture of which nothing is left', () => {
      const piece: Piece = [10_000, 5000, 20_000];
      const value = fields(
        [piece],
        [[10_000, 5000, 8000]],
        [
          [1000, 60_000],
          [1000, 30_000],
        ],
      );
      value.audio = [audioTrack('song', [playAudio('s', ...piece)])];
      const fitted = fitTimelineToPlay(value, to([1000, 60_000], [1000, 3000]));
      expect(fitted.video[1]!.clips[0]!.disabled).toBe(true);
      expect(songsOf(fitted)).toEqual([piece]);
    });

    it('is not taken from a picture that is a little out of step', () => {
      const value = whole([1000, 60_000], [1000, 50_000], [0, 1000, 60_000]);
      (value.video[0]!.clips[0] as PlayfieldClip).inPoint = 1100;
      const fitted = fitTimelineToPlay(value, to([1000, 60_000], [7000, 50_000]));
      expect(songsOf(fitted)).toEqual([[0, 1000, 60_000]]);
    });
  });

  describe('after its last piece', () => {
    /** Both plays to 20 s, then the second alone in a piece from 25 s. */
    const cut = (picture: Range, piece: Range) => {
      const value = fields(
        [[0, 1000, 20_000]],
        [
          [0, 1000, 20_000],
          [picture[0] - 1000, ...picture],
        ],
        [
          [1000, 20_000],
          [1000, 50_000],
        ] as never,
      );
      value.audio = [
        audioTrack('song', [
          playAudio('s', 0, 1000, 20_000),
          playAudio('t', piece[0] - 1000, ...piece),
        ]),
        audioTrack('second', [ofSecond(playAudio('u', 0, 1000, 50_000))]),
      ];
      return value;
    };

    it('goes on to the end of a play that became longer', () => {
      const value = cut([25_000, 26_000], [25_000, 26_000]);
      expect(songsOf(fitTimelineToPlay(value, to([1000, 200_000], [1000, 50_000])))).toEqual([
        [0, 1000, 25_000],
        [24_000, 25_000, 200_000],
      ]);
    });

    it('goes on though it had ended after the pictures', () => {
      const value = cut([25_000, 26_000], [25_000, 28_000]);
      expect(songsOf(fitTimelineToPlay(value, to([1000, 200_000], [1000, 50_000])))).toEqual([
        [0, 1000, 25_000],
        [24_000, 25_000, 200_000],
      ]);
    });

    it('stays silent where it was cut short under a picture', () => {
      const value = cut([25_000, 50_000], [25_000, 26_000]);
      expect(songsOf(fitTimelineToPlay(value, to([1000, 200_000], [1000, 50_000])))).toEqual([
        [0, 1000, 25_000],
        [24_000, 25_000, 26_000],
      ]);
    });

    it('stays silent where the last piece is moved', () => {
      const value = cut([25_000, 26_000], [25_000, 26_000]);
      value.audio[0]!.clips[1]!.start = 24_300;
      const [, last] = songsOf(fitTimelineToPlay(value, to([1000, 200_000], [1000, 50_000])));
      expect(last).toEqual([24_300, 25_000, 26_000]);
    });

    it('goes back before its first piece to a play that begins earlier', () => {
      const value = fields(
        [[24_000, 25_000, 50_000]],
        [
          [0, 1000, 3000],
          [24_000, 25_000, 50_000],
        ],
        [
          [25_000, 50_000],
          [1000, 50_000],
        ],
      );
      value.playExtent.start = 25_000;
      value.others![0]!.playExtent.start = 1000;
      value.audio = [
        audioTrack('song', [playAudio('s', 0, 1000, 3000), playAudio('t', 24_000, 25_000, 50_000)]),
        audioTrack('second', [ofSecond(playAudio('u', 0, 1000, 50_000))]),
      ];
      const fitted = fitTimelineToPlay(value, to([500, 50_000], [1000, 50_000]));
      expect(songsOf(fitted)).toEqual([
        [0, 500, 3000],
        [2500, 3000, 50_000],
      ]);
    });
  });

  it('is read from where it was in a piece that goes off', () => {
    const value = fields([[0, 1000, 20_000]], [[25_000, 26_000, 40_000]], [
      [1000, 20_000],
      [1000, 40_000],
    ] as never);
    value.audio = [
      audioTrack('song', [playAudio('s', 0, 1000, 10_000), playAudio('t', 9000, 10_000, 20_000)]),
    ];
    const fitted = fitTimelineToPlay(value, to([1000, 5000], [1000, 40_000]));
    expect(fitted.audio[0]!.clips).toMatchObject([
      { id: 's', start: 0, outPoint: 5000 },
      { id: 't', disabled: true, start: 9000, inPoint: 10_000 },
    ]);
  });

  it('stops with the picture over it where the second play goes on only later', () => {
    const value = fields(
      [[0, 1000, 20_000]],
      [[19_000, 20_000, 50_000]],
      [
        [1000, 20_000],
        [1000, 50_000],
      ],
    );
    value.audio = [audioTrack('song', [playAudio('s', 0, 1000, 20_000)])];
    expect(songsOf(fitTimelineToPlay(value, to([1000, 10_000], [1000, 50_000])))).toEqual([
      [0, 1000, 10_000],
    ]);
  });

  describe('with plays that are out of step', () => {
    type Cuts = Parameters<typeof fields>[0];
    const apart = (first: Cuts, second: Cuts, was: [Range, Range], ...tracks: Piece[][]) => {
      const value = fields(first, second, was as never);
      value.audio = tracks.map((pieces, index) =>
        audioTrack(
          `sound-${index}`,
          pieces.map((piece, n) => playAudio(`s${index}${n}`, ...piece)),
        ),
      );
      return value;
    };
    const whole: Range = [1000, 60_000];

    it('sounds on under the second play where the first, in step with it, ends sooner', () => {
      const value = apart([[0, ...whole]], [[100, ...whole]], [whole, whole], [[0, ...whole]]);
      expect(songsOf(fitTimelineToPlay(value, to([1000, 20_000], whole)))).toEqual([[0, ...whole]]);
      const both = fitTimelineToPlay(value, to([1000, 20_000], [1000, 40_000]));
      expect(songsOf(both)).toEqual([[0, 1000, 40_000]]);
    });

    it('sounds from the second play on where the first, in step with it, begins later', () => {
      const value = apart(
        [[30_000, ...whole]],
        [[30_100, ...whole]],
        [whole, whole],
        [[30_000, ...whole]],
      );
      const fitted = fitTimelineToPlay(value, to([20_000, 60_000], [5000, 60_000]));
      expect(fitted.video[1]!.clips).toMatchObject([{ start: 15_100, inPoint: 5000 }]);
      expect(songsOf(fitted)).toEqual([[15_100, 5100, 60_000]]);
    });

    it.each([
      ['longer at its end', [5000, 50_000], [30_000, 5000, 50_100]],
      ['longer at its beginning', [2000, 40_000], [27_100, 2100, 40_000]],
    ] as [string, Range, Piece][])('goes on with the second play, %s', (_, grown, song) => {
      const was: Range = [5000, 40_000];
      // The first play goes on past its picture, so no end of the song is an end of the plays.
      const first: Range = [1000, 60_000];
      const value = apart([[30_000, ...was]], [[30_100, ...was]], [first, was], [[30_000, ...was]]);
      expect(songsOf(fitTimelineToPlay(value, to(first, grown)))).toEqual([song]);
    });

    it('ends where both plays have ended', () => {
      const was: Range = [5000, 40_000];
      const value = apart([[0, ...was]], [[100, ...was]], [was, was], [[0, ...was]]);
      const fitted = fitTimelineToPlay(value, to(was, [5000, 50_000]));
      expect(songsOf(fitted)).toEqual([[0, 5000, 50_000]]);
    });

    it('stays where it was ended by hand under the play that is not in step', () => {
      const was: [Range, Range] = [[1000, 20_000], whole];
      const value = apart([[0, 1000, 20_000]], [[0, 6000, 60_000]], was, [[0, 1000, 20_000]]);
      expect(songsOf(fitTimelineToPlay(value, to(was[0], [1000, 70_000])))).toEqual([
        [0, 1000, 20_000],
      ]);
      const sooner = fitTimelineToPlay(value, to([1000, 10_000], whole));
      expect(songsOf(sooner)).toEqual([[0, 1000, 20_000]]);
      const later = fitTimelineToPlay(value, to([1000, 30_000], whole));
      expect(songsOf(later)).toEqual([[0, 1000, 30_000]]);
    });

    it('begins with the pictures that are left', () => {
      const value = apart(
        [[10_000, 5000, 20_000]],
        [[10_000, 5000, 8000]],
        [whole, [1000, 30_000]],
        [[10_000, 5000, 20_000]],
      );
      const fitted = fitTimelineToPlay(value, to([8000, 60_000], [1000, 3000]));
      expect(fitted.video[1]!.clips[0]!.disabled).toBe(true);
      expect(songsOf(fitted)).toEqual([[10_000, 8000, 20_000]]);
    });

    it('begins where the pictures begin, whatever the block before it had', () => {
      const value = apart(
        [[0, 1000, 10_000]],
        [[12_000, 20_000, 60_000]],
        [
          [1000, 10_000],
          [20_000, 60_000],
        ],
        [
          [0, 1000, 10_000],
          [12_000, 20_000, 60_000],
        ],
      );
      const fitted = fitTimelineToPlay(value, to([1000, 10_000], [10_000, 60_000]));
      expect(songsOf(fitted)).toEqual([
        [0, 1000, 10_000],
        [12_000, 10_000, 60_000],
      ]);
    });

    it('does not go back before a beginning made by hand for the piece after it', () => {
      const value = apart(
        [[10_000, 12_000, 40_000]],
        [[0, 2000, 9000]],
        [
          [12_000, 40_000],
          [2000, 40_000],
        ],
        [
          [1500, 3500, 9000],
          [10_000, 12_000, 40_000],
        ],
      );
      value.audio.push(audioTrack('second', [ofSecond(playAudio('u', 0, 2000, 40_000))]));
      const fitted = fitTimelineToPlay(value, to([2500, 40_000], [2000, 40_000]));
      expect(songsOf(fitted)).toEqual([
        [1500, 3500, 9000],
        [7000, 9000, 40_000],
      ]);
    });
  });

  describe('in pieces that are set apart from one another', () => {
    const set = (first: Range, second: Range, ...songs: Piece[]): EditTimeline => {
      const value = fields(
        [[20_000, ...first]],
        [[20_000 + second[0] - first[0], ...second]],
        [first, second],
      );
      value.audio = [
        audioTrack(
          'song',
          songs.map((piece, n) => playAudio(`s${n}`, ...piece)),
        ),
      ];
      return value;
    };

    it('does not begin sooner in the piece before, which is not in step', () => {
      const value = set(
        [7000, 38_000],
        [9500, 31_000],
        [20_000, 6000, 8000],
        [22_000, 7000, 12_000],
      );
      const fitted = fitTimelineToPlay(value, to([18_000, 40_000], [1500, 42_000]));
      expect(songsOf(fitted)).toEqual([[22_000, 1500, 12_000]]);
    });

    it('ends at the nearest of the pieces after it', () => {
      const value = set(
        [7500, 36_000],
        [8000, 37_000],
        [20_000, 6500, 8000],
        [22_000, 7500, 11_000],
        [28_000, 12_500, 13_500],
      );
      const fitted = fitTimelineToPlay(value, to([2500, 40_500], [11_500, 27_500]));
      expect(songsOf(fitted)).toEqual([
        [21_000, 2500, 3500],
        [22_000, 2500, 11_000],
        [33_000, 12_500, 13_500],
      ]);
    });
  });

  describe('at one time', () => {
    const two = (songs: Piece[][], second: Piece[]): EditTimeline => {
      const value = fields(
        [[3000, 2000, 31_000]],
        second as never,
        [
          [2000, 31_000],
          [4500, 42_500],
        ] as never,
      );
      value.audio = songs.map((pieces, index) =>
        audioTrack(
          `sound-${index}`,
          pieces.map((piece, n) => playAudio(`s${index}${n}`, ...piece)),
        ),
      );
      return value;
    };
    const SECOND: Piece[] = [
      [5600, 4500, 35_000],
      [36_500, 35_000, 42_500],
    ];

    it.each([
      ['two tracks', [[[36_500, 35_000, 42_500]], [[3000, 2000, 35_000]]]],
      [
        'one track',
        [
          [
            [3000, 2000, 35_000],
            [36_500, 35_000, 42_500],
          ],
        ],
      ],
    ] as [string, Piece[][]][])('is heard once where the first play grows: %s', (_, songs) => {
      const fitted = fitTimelineToPlay(two(songs, SECOND), to([2000, 45_500], [4500, 42_500]));
      const heard = songsOf(fitted).sort((a, b) => a[0] - b[0]);
      expect(heard).toEqual([
        [3000, 2000, 45_500],
        [46_900, 35_000, 42_500],
      ]);
    });

    it.each([
      ['which it does not reach', 31_050, 31_050],
      ['which it would run into', 45_500, 31_100],
    ])('ends by the video time of the next song at 1.5x, %s', (_, end, expected) => {
      // A later clip of the second play, far out of step, lies on the first block at 22.4 s.
      const value = fields([[3000, 2000, 31_000]], [[4767, 4500, 35_000]], [
        [2000, 31_000],
        [4500, 42_500],
      ] as never);
      value.clockRate = 1.5;
      value.video.push(videoTrack('later', [ofSecond(gameplay('b2', 22_400, 35_000, 42_500))]));
      value.audio = [
        audioTrack('late', [playAudio('b', 22_400, 35_000, 42_500)]),
        audioTrack('early', [playAudio('a', 3000, 2000, 31_000)]),
      ];
      const fitted = fitTimelineToPlay(value, to([2000, end], [4500, 42_500], 1.5));
      const [late, early] = fitted.audio.map(piecesOn);
      expect(late).toEqual([[22_400, 35_000, 42_500]]);
      expect(early).toEqual([[3000, 2000, expected]]);
    });

    it.each([
      ['which it does not reach', 35_300],
      ['which it would run into', 45_500],
    ])('comes after the song of the first play at 1.5x, %s', (_, end) => {
      // The second block is 500 ms of video later than it would be in step with the first.
      const later = 3000 + (35_000 - 2000) / 1.5 + 500;
      const value = fields(
        [[3000, 2000, 31_000]],
        [
          [4767, 4500, 35_000],
          [later, 35_000, 42_500],
        ],
        [
          [2000, 31_000],
          [4500, 42_500],
        ] as never,
      );
      value.clockRate = 1.5;
      value.audio = [
        audioTrack('late', [playAudio('b', later, 35_000, 42_500)]),
        audioTrack('early', [playAudio('a', 3000, 2000, 35_000)]),
      ];
      const fitted = fitTimelineToPlay(value, to([2000, end], [4500, 42_500], 1.5));
      const [late, early] = fitted.audio.map(piecesOn);
      const firstEnds = 3000 + (end - 2000) / 1.5;
      const apart = later - (4767 + (35_000 - 4500) / 1.5);
      expect(early).toEqual([[3000, 2000, end]]);
      expect(late).toHaveLength(1);
      expect(late![0]![0]).toBeCloseTo(firstEnds + apart, 6);
      expect(late![0]!.slice(1)).toEqual([35_000, 42_500]);
    });

    it('begins after a song that it would go back over', () => {
      const value = fields(
        [[19_000, 19_000, 30_000]],
        [
          [3000, 3500, 17_000],
          [17_100, 17_000, 30_000],
        ],
        [
          [19_000, 40_000],
          [3500, 30_000],
        ] as never,
      );
      value.audio = [
        audioTrack('late', [playAudio('b', 19_000, 19_000, 30_000)]),
        audioTrack('early', [playAudio('a', 3000, 3500, 17_000)]),
      ];
      const fitted = fitTimelineToPlay(value, to([1000, 40_000], [3500, 30_000]));
      const [late, early] = fitted.audio.map(piecesOn);
      expect(early).toHaveLength(1);
      const [start, inPoint, outPoint] = early![0]!;
      expect(outPoint - inPoint).toBe(13_500);
      expect(late).toMatchObject([[start + 13_500, expect.any(Number), 30_000]]);
    });

    it('stays twice where it was made so', () => {
      const songs: Piece[][] = [[[3000, 2000, 35_000]], [[20_000, 10_000, 30_000]]];
      const value = two(songs, [[3000, 4500, 42_500]]);
      const same = fitTimelineToPlay(value, to([2000, 31_000], [4500, 42_500]));
      expect(same).toEqual(value);
    });
  });

  it('is one piece where too little is left of each', () => {
    const was: Range = [1000, 40_000];
    const now: Range = [5000, 40_000];
    const pieces: Piece[] = [
      [0, 1000, 5300],
      [4300, 5300, 5600],
    ];
    expect(songAfter([was, was], [now, now], [pieces])).toEqual([[[0, 5000, 5600]]]);
  });

  it('is in the next piece where too little is left of one', () => {
    const both: Range = [6000, 61_000];
    const pieces: Piece[] = [
      [0, 1000, 6300],
      [5300, 6300, 61_000],
    ];
    const was: Range = [1000, 61_000];
    expect(songAfter([was, was], [both, both], [pieces])).toEqual([[[0, 6000, 61_000]]]);
  });

  it('is not in the next piece where that is moved away from it', () => {
    const [was, now]: Range[] = [
      [1000, 61_000],
      [6000, 61_000],
    ];
    const pieces: Piece[] = [
      [0, 1000, 6300],
      [10_000, 6300, 61_000],
    ];
    const [track] = songAfter([was!, was!], [now!, now!], [pieces]);
    expect(track).toMatchObject([[expect.any(Number), 6300, 61_000]]);
  });

  it('keeps its end in a piece that is off', () => {
    const extents = [
      [1000, 20_000],
      [1000, 50_000],
    ] as [Range, Range];
    const value = fields([[0, 1000, 20_000]], [[0, 1000, 50_000]], extents as never);
    const off = { ...playAudio('s', 0, 1000, 50_000), disabled: true };
    value.audio = [audioTrack('sound', [off])];
    const fitted = fitTimelineToPlay(value, to([1000, 30_000], extents[1]));
    expect(fitted.audio[0]!.clips).toEqual([off]);
  });

  it('ends with the pictures of a block that has the first play only', () => {
    const value = fields(
      [[0, 1000, 40_000]],
      [[41_000, 1000, 47_000]],
      [
        [1000, 40_000],
        [1000, 47_000],
      ],
    );
    value.audio = [
      audioTrack('sound', [
        playAudio('s', 0, 1000, 22_000),
        playAudio('t', 21_000, 22_000, 40_000),
      ]),
    ];
    const fitted = fitTimelineToPlay(value, to([1000, 10_000], [1000, 47_000]));
    expect(fitted.audio[0]!.clips).toMatchObject([
      { id: 's', start: 0, inPoint: 1000, outPoint: 10_000 },
      { id: 't', disabled: true },
    ]);
  });

  it('stays where it ended before the pictures did, though its play ended there too', () => {
    const second: Range = [1000, 50_000];
    const tracks: Piece[][] = [[[0, 1000, 20_000]]];
    expect(songAfter([[1000, 20_000], second], [[1000, 30_000], second], tracks)).toEqual(tracks);
  });

  it('stays where a cut of the pictures is, though its play ended there and goes on', () => {
    const extents = [
      [1000, 20_000],
      [1000, 50_000],
    ] as [Range, Range];
    const others: [number, number, number][] = [
      [0, 1000, 20_000],
      [19_000, 20_000, 50_000],
    ];
    const value = fields([[0, 1000, 20_000]], others, extents as never);
    value.audio = [audioTrack('sound', [playAudio('s', 0, 1000, 20_000)])];
    const fitted = fitTimelineToPlay(value, to([1000, 30_000], extents[1]));
    expect(fitted.audio[0]!.clips).toMatchObject([{ start: 0, inPoint: 1000, outPoint: 20_000 }]);
  });

  it('goes on with the pictures while the next block, with its own song, comes later', () => {
    const extents = [
      [1000, 20_000],
      [1000, 50_000],
    ] as [Range, Range];
    const others: [number, number, number][] = [
      [0, 1000, 20_000],
      [24_000, 25_000, 50_000],
    ];
    const value = fields([[0, 1000, 20_000]], others, extents as never);
    value.audio = [
      audioTrack('sound', [playAudio('s', 0, 1000, 20_000)]),
      audioTrack('more', [playAudio('t', 24_000, 25_000, 50_000)]),
    ];
    const fitted = fitTimelineToPlay(value, to([1000, 30_000], extents[1]));
    expect(fitted.audio.map(({ clips }) => clips)).toMatchObject([
      [{ start: 0, inPoint: 1000, outPoint: 30_000 }],
      [{ start: 34_000, inPoint: 25_000, outPoint: 50_000 }],
    ]);
  });

  it('goes on with the pictures of a block that has the second play only', () => {
    const extents = [
      [1000, 50_000],
      [1000, 20_000],
    ] as [Range, Range];
    const value = fields([[19_000, 1000, 50_000]], [[0, 1000, 20_000]], extents as never);
    value.audio = [audioTrack('sound', [playAudio('s', 0, 1000, 20_000)])];
    const fitted = fitTimelineToPlay(value, to([1000, 50_000], [1000, 30_000]));
    expect(fitted.audio[0]!.clips).toMatchObject([{ start: 0, inPoint: 1000, outPoint: 30_000 }]);
  });

  it('is heard before pictures of which nothing is left', () => {
    const was: Range = [1000, 50_000];
    const value = fields([[9000, 10_000, 20_000]], [[9000, 10_000, 20_000]], [was, was] as never);
    value.audio = [audioTrack('sound', [playAudio('s', 0, 1000, 20_000)])];
    const fitted = fitTimelineToPlay(value, to([1000, 10_200]));
    expect(fitted.audio[0]!.clips).toMatchObject([{ outPoint: 10_200, disabled: false }]);
  });
});
