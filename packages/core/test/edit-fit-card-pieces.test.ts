// A card cut into pieces, fitted to a replay of another rate: the pieces go on being one card.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { onePlay } from '../src/edit/plays.ts';
import {
  audioTrack,
  facts,
  gameplay,
  playAudio,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';

/** The fixtures' play, from 3 s of the video (beatmap 1 s) to its end at 61 s, with `card` over it. */
function project(card: SceneClip): EditTimeline {
  return timeline({
    video: [videoTrack('play', [gameplay('g', 3000, 1000, 61_000)]), videoTrack('cards', [card])],
    audio: [audioTrack('game', [playAudio('ga', 3000, 1000, 61_000)])],
  });
}

const atRate = (value: EditTimeline, clockRate: number): EditTimeline =>
  fitTimelineToPlay(value, onePlay(facts({ clockRate })));

const piecesOf = (value: EditTimeline): SceneClip[] =>
  (value.video.find((track) => track.id === 'cards')!.clips as SceneClip[]).toSorted(
    (a, b) => a.start - b.start,
  );

/** The card cut at each of the video times `cuts`. */
function cutAt(value: EditTimeline, cuts: readonly number[]): EditTimeline {
  return cuts.reduce((made, at) => {
    const piece = piecesOf(made).find((c) => c.start < at && c.start + c.duration > at)!;
    return ok(made, { op: 'split', clips: [piece.id], at, alone: true }, CTX).timeline;
  }, value);
}

/** A results card from 9 s to 21 s of the video that shows the replay. */
const overPlay = () =>
  project(scene('r', 9000, 12_000, { scene: 'results', replay: { inPoint: 7000 } }));

/** `value` with every number to a millionth: the way to another rate and back is not exact to the bit. */
const rounded = (value: EditTimeline): unknown =>
  JSON.parse(
    JSON.stringify(value, (_, field: unknown) =>
      typeof field === 'number' ? Math.round(field * 1e6) / 1e6 : field,
    ),
  );

describe.each([1.5, 0.75])('a cut card at rate %s', (rate) => {
  it.each([
    { pieces: 'two', cuts: [13_000] },
    { pieces: 'three', cuts: [12_000, 16_000] },
  ])('in $pieces goes on from piece to piece, and is as before at rate 1 again', ({ cuts }) => {
    const cut = cutAt(overPlay(), cuts);
    const fitted = atRate(cut, rate);
    const pieces = piecesOf(fitted);
    expect(pieces).toHaveLength(cuts.length + 1);
    expect(pieces[0]!.duration).toBeCloseTo(piecesOf(cut)[0]!.duration / rate, 6);
    pieces.slice(1).forEach((piece, i) => {
      const before = pieces[i]!;
      expect(piece.start).toBeCloseTo(before.start + before.duration, 6);
      expect(piece.inPoint).toBeCloseTo(before.inPoint + before.duration, 6);
    });
    expect(rounded(atRate(fitted, 1))).toEqual(rounded(cut));
  });
});

describe('the pieces of a card that another rate only moves', () => {
  it('keep where in the card they start, after the play', () => {
    const cut = cutAt(project(scene('r', 63_000, 8000, { scene: 'results' })), [66_000]);
    const fitted = atRate(cut, 1.5);
    expect(piecesOf(fitted).map((c) => [c.duration, c.inPoint])).toEqual([
      [3000, 0],
      [5000, 3000],
    ]);
    expect(rounded(atRate(fitted, 1))).toEqual(rounded(cut));
  });

  it('leave a piece that does not go on from another where it starts in the card', () => {
    const apart = overPlay();
    const tracks = apart.video.find((track) => track.id === 'cards')!;
    tracks.clips.push(
      scene('later', 30_000, 6000, {
        scene: 'results',
        inPoint: 2000,
        replay: { inPoint: 28_000 },
      }),
    );
    expect(piecesOf(atRate(apart, 1.5))[1]!.inPoint).toBe(2000);
  });
});
