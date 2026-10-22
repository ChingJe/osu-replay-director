/**
 * Lazer from release 2025.530.0 records a frame at every judgement, and its
 * replays are judged at their recorded frames only (`RecordedFrameJudging`):
 * the updates between frames track sliders but judge nothing. Earlier
 * replays are judged at every update.
 */
import { describe, expect, it } from 'vitest';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import { framesWithUpdates } from '../src/game/updates.ts';
import type { RulesOptions } from '../src/rules/create.ts';
import { judgements, ofType } from './game-helpers.ts';
import { frame, lazerGame, play } from './lazer-helpers.ts';

type ReleaseOptions = Omit<RulesOptions, 'client' | 'mods'>;

/** The day before release 2025.530.0, and its day. */
const BEFORE = { playedAt: Date.UTC(2025, 4, 29) };
const FROM = { playedAt: Date.UTC(2025, 4, 30) };

/** The events of `frames` played with lazer's updates between them, as `options` tell the release. */
function playUpdated(
  map: Parameters<typeof lazerGame>[0],
  frames: readonly GameFrame[],
  options: ReleaseOptions,
): GameEvent[] {
  const game = lazerGame(map, [], options);
  return play(game, [...framesWithUpdates(frames, game.rules.updates)]);
}

/** [kind, time, result] of the slider points of `events`. */
function points(events: readonly GameEvent[], kind: string): [number, unknown][] {
  return ofType(events, 'sliderPoint')
    .filter((point) => point.kind === kind)
    .map((point) => [point.time, point.result]);
}

describe('judging at recorded frames', () => {
  // A slider from (100, 100) 280 px to the right, from 1000 to 2000 (0.28
  // px/ms), with a tick at 1500 (x 240). Follow area: 2.4 radii, 87.6 px.
  const slider = { hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
  const ballX = (time: number) => 100 + 0.28 * (time - 1000);

  it('judges a tick at the first recorded frame from its time, not at an update', () => {
    // The frame before the tick follows the ball; the one after it is
    // 160 px below it. The update at 1500 is halfway, 80 px off: tracked.
    const frames = [
      frame(1000, 100, 100, ['left']),
      frame(1495, 238.6, 100, ['left']),
      frame(1505, 240, 260, ['left']),
      frame(2000, 380, 100, ['left']),
      frame(2010, 380, 100),
    ];
    expect(points(playUpdated(slider, frames, BEFORE), 'tick')).toEqual([[1500, 'largeTickHit']]);
    expect(points(playUpdated(slider, frames, FROM), 'tick')).toEqual([[1505, 'largeTickMiss']]);
    // The release by its client version too.
    expect(
      points(playUpdated(slider, frames, { clientVersion: '2025.528.0-lazer' }), 'tick'),
    ).toEqual([[1500, 'largeTickHit']]);
    expect(
      points(playUpdated(slider, frames, { clientVersion: '2025.530.0-lazer' }), 'tick'),
    ).toEqual([[1505, 'largeTickMiss']]);
    // A replay of unknown release (score version 30000017 tells of 2026):
    // the current rules.
    const recent = { replayVersion: 30000017, playedAt: 0 };
    expect(points(playUpdated(slider, frames, recent), 'tick')).toEqual([[1505, 'largeTickMiss']]);
    // No replay at all (Auto, live input): every update judges.
    expect(points(playUpdated(slider, frames, {}), 'tick')).toEqual([[1500, 'largeTickHit']]);
  });

  it('judges at a recorded frame what is due up to half a millisecond after it', () => {
    // Recorded times are rounded: a frame at 1499.6 may be the tick's own.
    const around = (time: number) => [
      frame(1000, 100, 100, ['left']),
      frame(time, ballX(time), 100, ['left']),
      frame(1505, 240, 260, ['left']),
      frame(2000, 380, 100, ['left']),
      frame(2010, 380, 100),
    ];
    expect(points(playUpdated(slider, around(1499.6), FROM), 'tick')).toEqual([
      [1499.6, 'largeTickHit'],
    ]);
    expect(points(playUpdated(slider, around(1499.4), FROM), 'tick')).toEqual([
      [1505, 'largeTickMiss'],
    ]);
  });

  it('hits a tail early at recorded frames only', () => {
    // Followed to 1900; the frame at 1999 is 120 px below the ball, so the
    // update at 1964 (36 ms before the end, when the tail can be hit
    // early) is about 78 px off and still tracked. At the frames from 1999
    // on the slider is lost.
    const frames = (last: GameFrame) => [
      frame(1000, 100, 100, ['left']),
      frame(1500, 240, 100, ['left']),
      last,
      frame(1999, 379.72, 220, ['left']),
      frame(2010, 380, 220),
    ];
    const followed = frame(1900, 352, 100, ['left']);
    expect(points(playUpdated(slider, frames(followed), BEFORE), 'tail')).toEqual([
      [1964, 'sliderTailHit'],
    ]);
    expect(points(playUpdated(slider, frames(followed), FROM), 'tail')).toEqual([
      [2010, 'ignoreMiss'],
    ]);
    // A recorded frame on the ball half a millisecond before the tail can
    // be hit early hits it.
    const at = (time: number) => frame(time, ballX(time), 100, ['left']);
    expect(points(playUpdated(slider, frames(at(1963.6)), FROM), 'tail')).toEqual([
      [1963.6, 'sliderTailHit'],
    ]);
    expect(points(playUpdated(slider, frames(at(1963.4)), FROM), 'tail')).toEqual([
      [2010, 'ignoreMiss'],
    ]);
  });

  it('misses a circle at the first recorded frame after the 50 window', () => {
    // OD 8.3: the 50 window is 117 ms before 2025-07-10 (a little less).
    const circle = { od: 8.3, hitObjects: ['100,100,1000,1,0'] };
    const frames = [frame(1100, 0, 0), frame(1200, 0, 0)];
    const misses = (options: ReleaseOptions) =>
      judgements(playUpdated(circle, frames, options)).map((event) => [event.result, event.time]);
    expect(misses(BEFORE)).toEqual([[0, 1117]]);
    expect(misses(FROM)).toEqual([[0, 1200]]);
  });

  it('misses a slider head at the first recorded frame after the 50 window', () => {
    // The same for the head of a slider from 1000 to 2000, never clicked.
    const late = { od: 8.3, hitObjects: ['100,100,1000,2,0,L|380:100,1,280'] };
    const frames = [frame(1100, 0, 0), frame(1200, 0, 0), frame(2100, 0, 0)];
    const head = (options: ReleaseOptions) =>
      points(playUpdated(late, frames, options), 'head').map(([time]) => time);
    expect(head(BEFORE)).toEqual([1117]);
    expect(head(FROM)).toEqual([1200]);
  });

  it('runs what is due within the tolerance of a recorded frame in time order', () => {
    // A spinner ends at 1833; at 333.333 ms a beat a slider from 1500 has a
    // tick at 1833.333. The recorded frame at 1832.9 is within half a
    // millisecond of both: the spinner ends there, before the tick.
    const map = {
      timingPoints: ['0,333.333,4,1,0,100,1,0'],
      hitObjects: ['256,192,1000,12,0,1833', '100,100,1500,2,0,L|380:100,1,280'],
    };
    const frames = [frame(1000, 0, 0), frame(1700, 0, 0), frame(1832.9, 0, 0), frame(2300, 0, 0)];
    const events = play(lazerGame(map, [], FROM), frames);
    const spinnerEnd = events.findIndex((e) => e.type === 'judgement' && e.objectIndex === 0);
    const tick = events.findIndex((e) => e.type === 'sliderPoint' && e.kind === 'tick');
    expect(events[spinnerEnd]).toMatchObject({ time: 1832.9 });
    expect(events[tick]).toMatchObject({ time: 1832.9 });
    expect(spinnerEnd).toBeLessThan(tick);
  });

  it('judges the points that waited for a missed head at the next recorded frame', () => {
    // At 125 ms a beat (1.12 px/ms) a 280 px slider from 1000 to 1250 has a
    // tick at 1125 (x 240), which waits for the head. The head is never
    // clicked (the key went down far from it) and is missed at 1200 (OD 0:
    // the 50 window is 200 ms); the tick is then judged at the next
    // evaluation. The cursor follows the ball up to 1200 and is 200 px
    // below it at 1240.
    const fast = {
      od: 0,
      timingPoints: ['0,125,4,1,0,100,1,0'],
      hitObjects: ['100,100,1000,2,0,L|380:100,1,280'],
    };
    const x = (time: number) => Math.min(380, 100 + 1.12 * (time - 1000));
    const frames = [
      frame(300, 0, 0, ['left']),
      ...[1000, 1050, 1100, 1150, 1200].map((time) => frame(time, x(time), 100, ['left'])),
      frame(1240, x(1240), 300, ['left']),
      frame(1300, 380, 300),
    ];
    // Before: the update right after the deadline, still on the ball.
    expect(points(playUpdated(fast, frames, BEFORE), 'tick')).toEqual([[1201, 'largeTickHit']]);
    // From 2025.530.0: the next recorded frame, which has lost the slider.
    expect(points(playUpdated(fast, frames, FROM), 'tick')).toEqual([[1240, 'largeTickMiss']]);
  });
});
