import { describe, expect, it } from 'vitest';
import type { AudioClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { audioTrack, playAudio } from './edit-fixtures.ts';
import { fields, ofSecond, said, to } from './two-plays-fixtures.ts';

const END = 5600;
const LAST = 50_000;
const MIDDLE = 20_000;
const GROWN = to([5700, 45_000], [5700, LAST]);

/** The picture of the second play goes on from `next`; the song is in three pieces, the last after `MIDDLE`. */
function cut(next: number, tracks: Readonly<Record<string, readonly string[]>>): EditTimeline {
  const extents = [
    [1000, END],
    [1000, LAST],
  ];
  const others = [
    [0, 1000, END],
    [next - 1000, next, LAST],
  ] as const;
  const value = fields([[0, 1000, END]], others, extents as never);
  const pieces = {
    first: playAudio('first', 0, 1000, END),
    middle: playAudio('middle', next - 1000, next, MIDDLE),
    last: playAudio('last', MIDDLE - 1000, MIDDLE, LAST),
  };
  value.audio = [
    ...Object.entries(tracks).map(([id, names]) =>
      audioTrack(
        id,
        names.map((name) => pieces[name as keyof typeof pieces]),
      ),
    ),
    audioTrack('second', [ofSecond(playAudio('u', 0, 1000, LAST))]),
  ];
  return value;
}

const SHARED = { a: ['middle'], b: ['first', 'last'] };
const APART = { a: ['middle'], b: ['first'], c: ['last'] };

/** The pieces of the song after a fit, by their ids: where each starts and what it plays. */
const songOf = (value: EditTimeline, facts = GROWN): Record<string, unknown> =>
  Object.fromEntries(
    fitTimelineToPlay(value, facts)
      .audio.filter(({ id }) => id !== 'second')
      .flatMap(({ clips }) => clips)
      .map((clip) => {
        const { id, start, inPoint, outPoint, disabled } = clip as Extract<
          AudioClip,
          { part: 'play' }
        >;
        return [id, disabled ? 'off' : [start, inPoint, outPoint]];
      }),
  );

describe('the order two plays are fitted in', () => {
  it('has the pictures first, which go nowhere else for the song', () => {
    const silent = cut(6000, {});
    const pictures = said(fitTimelineToPlay(silent, GROWN));
    expect(said(fitTimelineToPlay(cut(6000, SHARED), GROWN))).toEqual(pictures);
    expect(pictures).toContain('b2 300: 6000-50000');
  });

  it('then has what is heard of the song, whichever tracks its pieces are on', () => {
    for (const next of [6000, 6200, 8000]) {
      expect(songOf(cut(next, SHARED))).toEqual(songOf(cut(next, APART)));
    }
  });

  it('gives no room on a track to a piece of the song that goes', () => {
    expect(songOf(cut(6000, SHARED))).toEqual({
      first: 'off',
      middle: [300, 6000, MIDDLE],
      last: [14_300, MIDDLE, LAST],
    });
  });

  it('gives a piece that stops at the next one no more room than that', () => {
    expect(songOf(cut(8000, SHARED))).toEqual({
      first: [0, 5700, 8000],
      middle: [2300, 8000, MIDDLE],
      last: [14_300, MIDDLE, LAST],
    });
  });

  it('puts what is off last, where nothing makes way for it', () => {
    const fitted = fitTimelineToPlay(cut(6000, SHARED), GROWN);
    const without = fitTimelineToPlay(cut(6000, { a: ['middle'], b: ['last'] }), GROWN);
    const on = ({ video, audio }: EditTimeline) =>
      [...video, ...audio].map(({ clips }) => clips.filter(({ id }) => id !== 'first'));
    expect(on(fitted)).toEqual(on(without));
    expect(fitted.audio[1]!.clips.map(({ id }) => id).toSorted()).toEqual(['first', 'last']);
  });
});
