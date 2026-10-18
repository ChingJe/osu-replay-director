import { describe, expect, it } from 'vitest';
import { buildSchedule } from '../src/game/schedule.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { createRules } from '../src/rules/create.ts';
import { makeGame, makeMap } from './game-helpers.ts';
import { applied } from './mods.ts';

/**
 * 600 BPM (a beat, and so a slider tick, every 100 ms; sliders move 1.4 px/ms)
 * with hit windows 32 / 76 / 120 at OD 8:
 *
 * - 0: circle at 1000, hit window deadline 1120;
 * - 1: slider from 1020 to 1220 (280 px), tick at 1120, head deadline 1140;
 * - 2: circle at 1100, deadline 1220;
 * - 3: spinner from 1220 to 1600.
 *
 * At 1120 a slider tick and an earlier circle's deadline coincide; at 1220 a
 * spinner start, a circle deadline and a slider end do. Within one time the
 * order is starts, scoring points, deadlines, ends, whatever the object order.
 */
const scheduleOf = (beatmap: ProcessedBeatmap) =>
  buildSchedule(
    beatmap,
    createRules({ client: 'stable' }).hitWindows(beatmap.difficulty).hit50,
    (slider, eventIndex) => slider.events[eventIndex]!.time,
  );

const MAP = {
  timingPoints: ['0,100,4,1,0,100,1,0'],
  hitObjects: [
    '60,60,1000,1,0',
    '100,300,1020,2,0,L|380:300,1,280',
    '400,60,1100,1,0',
    '256,192,1220,12,0,1600',
  ],
};

const at = (time: number) =>
  scheduleOf(makeMap(MAP))
    .filter((scheduled) => scheduled.time === time)
    .map(({ action, objectIndex }) => ({ action, objectIndex }));

describe('schedule order at the same time', () => {
  it('runs a slider tick before another circle’s deadline', () => {
    expect(at(1120)).toEqual([
      { action: 'sliderPoint', objectIndex: 1 },
      { action: 'circleDeadline', objectIndex: 0 },
    ]);
  });

  it('runs starts, then deadlines, then ends', () => {
    expect(at(1220)).toEqual([
      { action: 'spinnerStart', objectIndex: 3 },
      { action: 'circleDeadline', objectIndex: 2 },
      { action: 'sliderEnd', objectIndex: 1 },
    ]);
  });

  it('starts a slider before scoring points and deadlines at the same time', () => {
    // Slider 1 starts at 1120 together with slider 0's tick and circle 2's deadline.
    const schedule = scheduleOf(
      makeMap({
        timingPoints: ['0,100,4,1,0,100,1,0'],
        hitObjects: [
          '100,300,1020,2,0,L|380:300,1,280',
          '100,100,1120,2,0,L|380:100,1,140',
          '400,60,1000,1,0',
        ],
      }),
    );
    // processBeatmap sorts by time: the circle at 1000 becomes object 0.
    expect(
      schedule
        .filter((scheduled) => scheduled.time === 1120)
        .map(({ action, objectIndex }) => ({ action, objectIndex })),
    ).toEqual([
      { action: 'sliderStart', objectIndex: 2 },
      { action: 'sliderPoint', objectIndex: 1 },
      { action: 'circleDeadline', objectIndex: 0 },
    ]);
  });

  it('reports the tick before the circle’s miss in the game', () => {
    const game = makeGame(MAP, { mods: applied('NF') });
    const events = game.advance(1130).filter((event) => event.time === 1120);
    expect(
      events.map((event) => [event.type, 'objectIndex' in event && event.objectIndex]),
    ).toEqual([
      ['sliderPoint', 1],
      ['judgement', 0],
    ]);
  });
});
