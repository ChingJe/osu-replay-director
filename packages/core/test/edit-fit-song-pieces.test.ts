// A song cut into pieces over the play, fitted to a replay of another rate: each later piece goes on
// in the song from where the one before it now stops.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, SongClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { onePlay } from '../src/edit/plays.ts';
import {
  audioTrack,
  facts,
  gameplay,
  playAudio,
  song,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';

/** The fixtures' play, from 3 s of the video (beatmap 1 s) to its end at 61 s, with `music` beside it. */
function project(music: SongClip): EditTimeline {
  return timeline({
    video: [videoTrack('play', [gameplay('g', 3000, 1000, 61_000)])],
    audio: [
      audioTrack('game', [playAudio('ga', 3000, 1000, 61_000)]),
      audioTrack('music', [music]),
    ],
  });
}

const atRate = (value: EditTimeline, clockRate: number): EditTimeline =>
  fitTimelineToPlay(value, onePlay(facts({ clockRate })));

const piecesOf = (value: EditTimeline): SongClip[] =>
  (value.audio.find((track) => track.id === 'music')!.clips as SongClip[]).toSorted(
    (a, b) => a.start - b.start,
  );

function cutAt(value: EditTimeline, cuts: readonly number[]): EditTimeline {
  return cuts.reduce((made, at) => {
    const piece = piecesOf(made).find((c) => c.start < at && c.start + c.duration > at)!;
    return ok(made, { op: 'split', clips: [piece.id], at, alone: true }, CTX).timeline;
  }, value);
}

/** Ms of the song a piece plays at `rate`. */
const played = ({ duration, speed }: SongClip, rate: number): number =>
  speed === 'play' ? duration * rate : duration;

const rounded = (value: EditTimeline): unknown =>
  JSON.parse(
    JSON.stringify(value, (_, field: unknown) =>
      typeof field === 'number' ? Math.round(field * 1e6) / 1e6 : field,
    ),
  );

describe.each([1.5, 0.75])('a cut song at rate %s', (rate) => {
  it.each([
    { speed: 'normal', from: 1000, cuts: [13_000] },
    { speed: 'normal', from: 1000, cuts: [2000, 24_000] },
    { speed: 'play', from: 0, cuts: [2000, 24_000] },
  ] as const)(
    '$speed, starting at $from ms, cut at $cuts, goes on from piece to piece and is as before at rate 1 again',
    ({ speed, from, cuts }) => {
      const cut = cutAt(project(song('s', from, 20_000, 30_000, speed)), cuts);
      const fitted = atRate(cut, rate);
      const pieces = piecesOf(fitted);
      expect(pieces).toHaveLength(cuts.length + 1);
      pieces.slice(1).forEach((piece, i) => {
        const before = pieces[i]!;
        expect(piece.start).toBeCloseTo(before.start + before.duration, 6);
        expect(piece.inPoint).toBeCloseTo(before.inPoint + played(before, rate), 6);
      });
      expect(rounded(atRate(fitted, 1))).toEqual(rounded(cut));
    },
  );
});

describe('the pieces of a song that do not go on from one another', () => {
  it('keep where in the song they start', () => {
    const cut = cutAt(project(song('s', 9000, 20_000, 12_000)), [13_000]);
    const [, later] = piecesOf(cut);
    const apart = ok(
      cut,
      { op: 'move', clips: [later!.id], delta: 500, alone: true },
      CTX,
    ).timeline;
    const fitted = atRate(apart, 1.5);
    expect(piecesOf(fitted)[1]!.inPoint).toBe(piecesOf(apart)[1]!.inPoint);
  });
});

describe('songs side by side that are not one song cut', () => {
  const side = (earlier: SongClip, later: SongClip): EditTimeline => {
    const value = project(earlier);
    const music = value.audio.find((track) => track.id === 'music')!;
    (music.clips as SongClip[]).push(later);
    return value;
  };

  it('keep where in the song the later starts when its start in the song was changed', () => {
    const apart = side(song('a', 9000, 20_000, 4000), song('b', 13_000, 24_500, 8000));
    const fitted = atRate(apart, 1.5);
    expect(piecesOf(fitted)[1]!.inPoint).toBe(24_500);
  });

  it('keep where in the song the later starts when the two play at different speeds', () => {
    const apart = side(song('a', 9000, 20_000, 4000), song('b', 13_000, 24_000, 8000, 'play'));
    const fitted = atRate(apart, 1.5);
    expect(piecesOf(fitted)[1]!.inPoint).toBe(24_000);
  });
});
