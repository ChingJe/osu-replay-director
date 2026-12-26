import { describe, expect, it } from 'vitest';
import { cursorAt, cursorPathOf } from '../src/edit/cursor-path.ts';
import type { CursorPath } from '../src/edit/cursor-path.ts';
import { clipCursorAt } from '../src/edit/cursor-reading.ts';
import type { EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { slowedTime } from '../src/edit/fail-clock.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { PerPlay, onePlay } from '../src/edit/plays.ts';
import type { GameFrame } from '../src/game/types.ts';
import { element, fail, facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { ofSecond, second, twoPlays } from './two-plays-fixtures.ts';

const at = (time: number, x: number, y = 192): GameFrame => ({
  time,
  position: { x, y },
  keys: [],
});

/** Across the playfield from beatmap 0 to 10 s: x is `time / 5000 - 1`. */
const ACROSS = cursorPathOf([at(0, 0), at(10_000, 512)]);
/** Back and forth every 50 ms, from 1 s on: what a smoothed cursor must even out. */
const SHAKING = cursorPathOf(
  Array.from({ length: 200 }, (_, i) =>
    at(1000 + i * 50, i % 2 === 0 ? 0 : 512, i % 3 === 0 ? 0 : 384),
  ),
);

const xAt = (time: number) => time / 5000 - 1;

const hud = (id: string, start: number, duration: number, inPoint: number, extra = {}) =>
  element(id, 'score', start, duration, { replay: { inPoint }, ...extra });

const factsOf = (cursor: CursorPath | undefined, failTime: number | null = null) =>
  new PerPlay<Readonly<PlayFacts>>(
    facts({ start: 0, end: 10_000, failTime }, cursor === undefined ? {} : { cursor }),
  );

/** Each clip on a track of its own. */
const onTracks = (clips: VideoClip[], extra: Partial<EditTimeline> = {}): EditTimeline =>
  timeline({
    playExtent: { start: 0, end: 10_000 },
    video: clips.map((clip) => videoTrack(`t-${clip.id}`, [clip])),
    ...extra,
  });

describe('the cursor an element reads', () => {
  it('is the cursor the playfield shows at the same moment', () => {
    const value = timeline({
      playExtent: { start: 0, end: 10_000 },
      video: [
        videoTrack('v', [gameplay('g', 2000, 1000, 9000)]),
        videoTrack('w', [hud('e', 2000, 6000, 1000)]),
      ],
    });
    const known = factsOf(ACROSS);
    for (const t of [2000, 3333, 5000, 7999]) {
      const [play] = ofKind(layersAt(input(value, { facts: onePlay(known.first) }), t), 'play');
      const shown = cursorAt(ACROSS, play!.time)!;
      const read = clipCursorAt(value, known, 'e', t)!;
      expect([read.x, read.y], `${t}`).toEqual([shown.x, shown.y]);
    }
  });

  it('averages the past in real time, so at 1.5x it reaches 1.5 times as far into the beatmap', () => {
    const lag = (rate: number) => {
      const value = onTracks([hud('e', 0, 6000, 1000)], { clockRate: rate });
      const read = clipCursorAt(value, factsOf(ACROSS), 'e', 2000)!;
      return read.x - read.smooth('x', 600);
    };
    // The weight falls in a straight line, so a steady motion is read about a third of the way back.
    expect(lag(1)).toBeCloseTo((200 * 1) / 5000, 3);
    expect(lag(1.5)).toBeCloseTo((200 * 1.5) / 5000, 3);
    expect(lag(1.5) / lag(1)).toBeCloseTo(1.5, 2);
  });

  it('evens out a cursor that shakes, more the longer it looks back', () => {
    const value = onTracks([hud('e', 0, 9000, 0)]);
    const read = clipCursorAt(value, factsOf(SHAKING), 'e', 5000)!;
    expect(Math.abs(read.smooth('x', 1000))).toBeLessThan(0.05);
    expect(Math.abs(read.smooth('x', 1000))).toBeLessThan(Math.abs(read.smooth('x', 60)));
    expect(read.smooth('y', 1000)).toBeCloseTo(1 / 3, 1);
  });

  it('is the same at a frame whatever was read before it, jumped to, played into or in parts', () => {
    const value = onTracks([hud('e', 1000, 8000, 500), fail('f', 9000)]);
    const known = factsOf(SHAKING, 9500);
    const read = (t: number) => {
      const cursor = clipCursorAt(value, known, 'e', t)!;
      return [
        cursor.x,
        cursor.y,
        cursor.smooth('x', 250),
        cursor.smooth('y', 1000),
        cursor.smooth('x', 7),
      ];
    };
    const frames = Array.from({ length: 600 }, (_, i) => 1000 + (i * 1000) / 60);
    const played = frames.map(read);
    const backwards = [...frames].reverse().map(read).reverse();
    const halves = [...frames.slice(300).map(read), ...frames.slice(0, 300).map(read)];
    const partsInOrder = [...halves.slice(300), ...halves.slice(0, 300)];
    expect(backwards).toEqual(played);
    expect(partsInOrder).toEqual(played);
    for (const i of [0, 17, 299, 300, 599]) expect(read(frames[i]!)).toEqual(played[i]);
  });

  it('goes on across the clips cut from one clip as it would in the one clip', () => {
    const whole = onTracks([hud('e', 2000, 6000, 1000)]);
    const cut = onTracks([hud('a', 2000, 1000, 1000), hud('b', 3000, 5000, 2000)]);
    const known = factsOf(SHAKING);
    for (const t of [3000, 3100, 3999]) {
      const one = clipCursorAt(whole, known, 'e', t)!;
      const part = clipCursorAt(cut, known, 'b', t)!;
      expect([part.x, part.smooth('x', 900), part.smooth('y', 300)]).toEqual([
        one.x,
        one.smooth('x', 900),
        one.smooth('y', 300),
      ]);
    }
  });

  it('slows with the play in a failure effect of its play, as the picture does', () => {
    // The play fails at 5000; the element reaches it at 6000, where the failure effect starts.
    const clips = [hud('e', 2000, 6000, 1000), fail('f', 6000, 1500)];
    const value = onTracks(clips, { playExtent: { start: 0, end: 5000 } });
    const known = factsOf(ACROSS, 5000);
    const read = (t: number) => clipCursorAt(value, known, 'e', t)!;
    expect(read(5500).x).toBeCloseTo(xAt(4500), 6);
    expect(read(6750).x).toBeCloseTo(xAt(slowedTime(5000, 0.5, 1500, 1)), 6);
    expect(read(7400).x).toBeCloseTo(xAt(slowedTime(5000, 1400 / 1500, 1500, 1)), 6);
    // An effect on a track that is off, or of another play, draws nothing: the cursor holds at the fail.
    const off = timeline({
      playExtent: { start: 0, end: 5000 },
      video: [videoTrack('v', [clips[0]!]), videoTrack('w', [clips[1]!], { disabled: true })],
    });
    expect(clipCursorAt(off, known, 'e', 6750)!.x).toBeCloseTo(xAt(5000), 6);
    const unused = onTracks([clips[0]!, { ...clips[1]!, disabled: true }], {
      playExtent: { start: 0, end: 5000 },
    });
    expect(clipCursorAt(unused, known, 'e', 6750)!.x).toBeCloseTo(xAt(5000), 6);
  });

  it('holds where the path holds before the play starts', () => {
    const late = cursorPathOf([at(500, 128), at(10_000, 512)]);
    const value = onTracks([hud('e', 1000, 8000, 0)]);
    const read = clipCursorAt(value, factsOf(late), 'e', 1000)!;
    expect(read.x).toBe(cursorAt(late, 0)!.x);
    expect(read.smooth('x', 1000)).toBe(read.x);
  });

  it('reads the play of its own clip beside another play', () => {
    const value = onTracks(
      [hud('one', 0, 9000, 0), ofSecond(hud('two', 0, 9000, 0)), fail('f', 2000)],
      {
        others: second(0, 3000),
      },
    );
    const left = cursorPathOf([at(0, 0), at(10_000, 0)]);
    const both = twoPlays(
      facts({ start: 0, end: 10_000, failTime: 2000 }, { cursor: left }),
      facts({ start: 0, end: 10_000, failTime: 3000 }, { cursor: ACROSS }),
    );
    const known = new PerPlay(
      both.first,
      both.others.map(({ play, facts: f }) => [play, f] as const),
    );
    expect(clipCursorAt(value, known, 'one', 4000)!.x).toBe(-1);
    expect(clipCursorAt(value, known, 'two', 2500)!.x).toBeCloseTo(xAt(2500), 6);
    // The second play failed too, but the failure effect on the time line is the first play's.
    expect(clipCursorAt(value, known, 'two', 3500)!.x).toBeCloseTo(xAt(3000), 6);
  });

  it('is no value without a cursor: no path, a path with no place, or an element of the result', () => {
    const value = onTracks([hud('e', 0, 9000, 0), element('r', 'score', 0, 9000)]);
    expect(clipCursorAt(value, factsOf(undefined), 'e', 1000)).toBeNull();
    expect(clipCursorAt(value, factsOf(cursorPathOf([])), 'e', 1000)).toBeNull();
    expect(clipCursorAt(value, factsOf(ACROSS), 'r', 1000)).toBeNull();
  });
});
