import { describe, expect, it } from 'vitest';
import {
  parseBeatmap,
  processBeatmap,
  sliderBallAngleAt,
  sliderBallPositionAt,
  sliderProgressAt,
  sliderReverseArrowAngle,
  sliderStackedPositionAtProgress,
} from '../src/index.ts';
import { osu, process, sliderAt, expectPoint } from './process-fixture.ts';
import type { OsuOptions } from './process-fixture.ts';

describe('processBeatmap: difficulty', () => {
  it('converts CS, AR and OD', () => {
    const beatmap = process({ hitObjects: ['100,100,1000,1,0'] });
    expect(beatmap.difficulty.radius).toBeCloseTo(36.48, 10);
    expect(beatmap.difficulty.preempt).toBe(600);
    expect(beatmap.difficulty.fadeIn).toBe(400);
    expect(beatmap.difficulty.hitWindows).toEqual({ hit300: 32, hit100: 76, hit50: 120 });
  });

  it('uses a whole-millisecond preempt like stable', () => {
    const difficulty = ['CircleSize:4', 'OverallDifficulty:8', 'ApproachRate:9.6'];
    const beatmap = process({ difficulty, hitObjects: ['100,100,1000,1,0'] });
    expect(beatmap.difficulty.preempt).toBe(509);
    expect(beatmap.difficulty.fadeIn).toBe(400);
  });

  it('clamps settings to the ranges stable enforces', () => {
    const beatmap = process({
      difficulty: [
        'HPDrainRate:12',
        'CircleSize:-1',
        'OverallDifficulty:11',
        'ApproachRate:13',
        'SliderMultiplier:10',
        'SliderTickRate:0',
      ],
      hitObjects: ['100,100,1000,1,0'],
    });
    expect(beatmap.difficulty).toMatchObject({
      hpDrainRate: 10,
      circleSize: 0,
      overallDifficulty: 10,
      approachRate: 10,
      sliderMultiplier: 3.6,
      sliderTickRate: 0.5,
      preempt: 450,
    });
  });

  it('does not modify its input', () => {
    const parsed = parseBeatmap(osu({ hitObjects: ['100,100,1000,1,0', '100,100,1100,1,0'] }));
    const snapshot = structuredClone(parsed);
    processBeatmap(parsed);
    expect(parsed).toEqual(snapshot);
  });

  it('handles a beatmap without objects', () => {
    const beatmap = process({ hitObjects: [] });
    expect(beatmap.hitObjects).toEqual([]);
    expect(beatmap.maxCombo).toBe(0);
  });
});

describe('processBeatmap: circles and spinners', () => {
  it('keeps circle times and positions', () => {
    const beatmap = process({ hitObjects: ['100,150,1000,1,0'] });
    const circle = beatmap.hitObjects[0]!;
    expect(circle).toMatchObject({
      kind: 'circle',
      index: 0,
      time: 1000,
      endTime: 1000,
      position: { x: 100, y: 150 },
      endPosition: { x: 100, y: 150 },
      stackedPosition: { x: 100, y: 150 },
      stackHeight: 0,
    });
  });

  it('centres spinners and keeps their end time', () => {
    const beatmap = process({ hitObjects: ['10,20,1000,12,0,3000'] });
    expect(beatmap.hitObjects[0]).toMatchObject({
      kind: 'spinner',
      time: 1000,
      endTime: 3000,
      position: { x: 256, y: 192 },
      stackedPosition: { x: 256, y: 192 },
    });
  });

  it('sorts objects by time, keeping file order for equal times', () => {
    const beatmap = process({
      hitObjects: ['30,0,3000,1,0', '10,0,1000,1,0', '20,0,1000,1,0', '5,0,500,1,0'],
    });
    expect(beatmap.hitObjects.map((object) => object.position.x)).toEqual([5, 10, 20, 30]);
    expect(beatmap.hitObjects.map((object) => object.index)).toEqual([0, 1, 2, 3]);
  });

  it('truncates fractional coordinates like stable', () => {
    const beatmap = process({ hitObjects: ['100.9,150.9,1000,1,0'] });
    expect(beatmap.hitObjects[0]!.position).toEqual({ x: 100, y: 150 });
  });
});

describe('processBeatmap: sliders', () => {
  it('computes duration from length, BPM and slider multiplier', () => {
    // 140 px at 140 px per 500 ms beat.
    const slider = sliderAt(process({ hitObjects: ['100,100,1000,2,0,L|240:100,1,140'] }), 0);
    expect(slider.velocity).toBeCloseTo(0.28, 12);
    expect(slider.duration).toBeCloseTo(500, 9);
    expect(slider.spanDuration).toBeCloseTo(500, 9);
    expect(slider.endTime).toBeCloseTo(1500, 9);
    expect(slider.tailJudgeTime).toBeCloseTo(1464, 9);
    expect(slider.slides).toBe(1);
    expectPoint(slider.endPosition, 240, 100);
    expect(slider.path.length).toBe(140);
  });

  it('applies the slider velocity of the green line in effect', () => {
    const beatmap = process({
      timingPoints: ['0,500,4,1,0,100,1,0', '2000,-50,4,1,0,100,0,0', '4000,-200,4,1,0,100,0,0'],
      hitObjects: [
        '100,100,1000,2,0,L|240:100,1,140',
        '100,100,2000,2,0,L|240:100,1,140',
        '100,100,4000,2,0,L|240:100,1,140',
      ],
    });
    expect(sliderAt(beatmap, 0).duration).toBeCloseTo(500, 9);
    expect(sliderAt(beatmap, 1).duration).toBeCloseTo(250, 9);
    expect(sliderAt(beatmap, 2).duration).toBeCloseTo(1000, 9);
  });

  it('uses the timing in effect at the slider start for its whole length', () => {
    const beatmap = process({
      timingPoints: ['0,500,4,1,0,100,1,0', '1100,-50,4,1,0,100,0,0'],
      hitObjects: ['100,100,1000,2,0,L|240:100,1,140'],
    });
    expect(sliderAt(beatmap, 0).duration).toBeCloseTo(500, 9);
  });

  it('uses the first red line and velocity 1 for a slider before any timing point', () => {
    const beatmap = process({
      timingPoints: ['5000,250,4,1,0,100,1,0', '5000,-50,4,1,0,100,0,0'],
      hitObjects: ['100,100,1000,2,0,L|240:100,1,140'],
    });
    // 140 px per 250 ms beat, not doubled by the green line.
    expect(sliderAt(beatmap, 0).duration).toBeCloseTo(250, 9);
  });

  it('generates ticks, repeats and tail in time order', () => {
    // 350 px, 3 spans of 1250 ms, ticks at 140 and 280 px.
    const slider = sliderAt(process({ hitObjects: ['100,100,1000,2,0,L|450:100,3,350'] }), 0);
    expect(slider.spanDuration).toBeCloseTo(1250, 9);
    expect(slider.endTime).toBeCloseTo(4750, 9);
    expect(slider.events.map((event) => event.kind)).toEqual([
      'head',
      'tick',
      'tick',
      'repeat',
      'tick',
      'tick',
      'repeat',
      'tick',
      'tick',
      'tail',
    ]);
    const times = [1000, 1500, 2000, 2250, 2500, 3000, 3500, 4000, 4500, 4714];
    slider.events.forEach((event, i) => {
      expect(event.time).toBeCloseTo(times[i]!, 6);
    });
    const xs = [100, 240, 380, 450, 380, 240, 100, 240, 380, 450];
    slider.events.forEach((event, i) => {
      expectPoint(event.stackedPosition, xs[i]!, 100);
    });
    expectPoint(slider.endPosition, 450, 100);
  });

  it('ends on the head for an even number of spans', () => {
    const slider = sliderAt(process({ hitObjects: ['100,100,1000,2,0,L|240:100,2,140'] }), 0);
    expect(slider.endTime).toBeCloseTo(2000, 9);
    expectPoint(slider.endPosition, 100, 100);
    expect(slider.events.map((event) => event.kind)).toEqual(['head', 'repeat', 'tail']);
    expectPoint(slider.events[1]!.stackedPosition, 240, 100);
    expectPoint(slider.events[2]!.stackedPosition, 100, 100);
  });

  it('orders the tail before a repeat it precedes on a very short slider', () => {
    // 5.6 px at 0.28 px/ms = 20 ms per span, 3 spans: tail judged at the 30 ms midpoint.
    const slider = sliderAt(process({ hitObjects: ['100,100,1000,2,0,L|200:100,3,5.6'] }), 0);
    expect(slider.duration).toBeCloseTo(60, 9);
    expect(slider.tailJudgeTime).toBeCloseTo(1030, 9);
    expect(slider.events.map((event) => event.kind)).toEqual(['head', 'repeat', 'tail', 'repeat']);
    const times = slider.events.map((event) => event.time);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('counts tick rate 2', () => {
    const slider = sliderAt(
      process({
        difficulty: ['CircleSize:4', 'SliderMultiplier:1.4', 'SliderTickRate:2'],
        hitObjects: ['100,100,1000,2,0,L|450:100,1,280'],
      }),
      0,
    );
    // Ticks every 70 px: 70, 140, 210 (280 is the end).
    expect(slider.tickDistance).toBeCloseTo(70, 9);
    expect(slider.events.filter((event) => event.kind === 'tick')).toHaveLength(3);
  });

  it('drops the repeats of a slider without length', () => {
    const beatmap = process({ hitObjects: ['100,100,1000,2,0,L|100:100,5,0,2|4|8|2|4|8'] });
    const slider = sliderAt(beatmap, 0);
    expect(slider.slides).toBe(1);
    expect(slider.duration).toBe(0);
    expect(slider.events.map((event) => event.kind)).toEqual(['head', 'tail']);
    expect(slider.edgeSounds.map((sound) => sound.hitSound)).toEqual([2, 8]);
    expect(beatmap.maxCombo).toBe(2);
  });

  it('builds curve paths relative to the head', () => {
    const slider = sliderAt(
      process({ hitObjects: ['100,100,1000,2,0,P|200:200|300:100,1,300'] }),
      0,
    );
    expect(slider.path.points[0]).toEqual({ x: 0, y: 0 });
    expect(slider.path.length).toBe(300);
    // 300 px along a half circle of radius 100 (314.16 px): just short of (300, 100).
    expect(slider.endPosition.x).toBeGreaterThan(295);
    expect(slider.endPosition.y).toBeGreaterThan(100);
    // On the circle around (200, 100), give or take the 0.1 px approximation tolerance.
    const fromCentre = Math.hypot(slider.endPosition.x - 200, slider.endPosition.y - 100);
    expect(Math.abs(fromCentre - 100)).toBeLessThan(0.11);
  });

  it('counts max combo as circles + spinners + slider events', () => {
    const beatmap = process({
      hitObjects: [
        '100,100,1000,1,0',
        '100,100,2000,2,0,L|450:100,3,350', // head + 6 ticks + 2 repeats + tail
        '256,192,8000,12,0,9000',
        '300,300,10000,2,0,L|370:300,1,70', // head + tail
      ],
    });
    expect(beatmap.maxCombo).toBe(1 + 10 + 1 + 2);
  });
});

describe('slider queries', () => {
  const beatmap = process({ hitObjects: ['100,100,1000,2,0,L|200:100|200:200,3,200'] });
  const slider = sliderAt(beatmap, 0);
  // Span duration: 200 / 0.28 ms.
  const span = 200 / 0.28;

  it('reports span and path progress', () => {
    expect(sliderProgressAt(slider, 1000)).toEqual({
      spanIndex: 0,
      pathProgress: 0,
      reversed: false,
    });
    const first = sliderProgressAt(slider, 1000 + span * 0.25);
    expect(first.spanIndex).toBe(0);
    expect(first.pathProgress).toBeCloseTo(0.25, 9);
    const second = sliderProgressAt(slider, 1000 + span * 1.25);
    expect(second.spanIndex).toBe(1);
    expect(second.reversed).toBe(true);
    expect(second.pathProgress).toBeCloseTo(0.75, 9);
    const third = sliderProgressAt(slider, 1000 + span * 2.5);
    expect(third.spanIndex).toBe(2);
    expect(third.reversed).toBe(false);
    expect(third.pathProgress).toBeCloseTo(0.5, 9);
  });

  it('clamps to the slider lifetime', () => {
    expect(sliderProgressAt(slider, 0)).toEqual({ spanIndex: 0, pathProgress: 0, reversed: false });
    expect(sliderProgressAt(slider, 99999)).toEqual({
      spanIndex: 2,
      pathProgress: 1,
      reversed: false,
    });
  });

  it('ends on the head for an even span count', () => {
    const even = sliderAt(process({ hitObjects: ['100,100,1000,2,0,L|240:100,2,140'] }), 0);
    expect(sliderProgressAt(even, even.endTime)).toEqual({
      spanIndex: 1,
      pathProgress: 0,
      reversed: true,
    });
    expectPoint(sliderBallPositionAt(even, even.endTime + 100), 100, 100);
  });

  it('gives the ball position along the path through repeats', () => {
    expectPoint(sliderBallPositionAt(slider, 1000), 100, 100);
    expectPoint(sliderBallPositionAt(slider, 1000 + span * 0.25), 150, 100);
    expectPoint(sliderBallPositionAt(slider, 1000 + span * 0.75), 200, 150);
    expectPoint(sliderBallPositionAt(slider, 1000 + span), 200, 200);
    expectPoint(sliderBallPositionAt(slider, 1000 + span * 1.25), 200, 150);
    expectPoint(sliderBallPositionAt(slider, 1000 + span * 2.25), 150, 100);
    expectPoint(sliderStackedPositionAtProgress(slider, 0.5), 200, 100);
  });

  it('gives the direction of travel, flipped on reversed spans', () => {
    expect(sliderBallAngleAt(slider, 1000 + span * 0.25)).toBeCloseTo(0, 9);
    expect(sliderBallAngleAt(slider, 1000 + span * 0.75)).toBeCloseTo(Math.PI / 2, 9);
    expect(sliderBallAngleAt(slider, 1000 + span * 1.25)).toBeCloseTo(Math.PI * 1.5, 9);
    expect(sliderBallAngleAt(slider, 1000 + span * 1.75)).toBeCloseTo(Math.PI, 9);
  });

  it('points reverse arrows back along the path', () => {
    // At the far end the path arrives heading +y, so the arrow points -y.
    expect(sliderReverseArrowAngle(slider, true)).toBeCloseTo(Math.PI * 1.5, 9);
    // At the head the arrow points along the first segment.
    expect(sliderReverseArrowAngle(slider, false)).toBeCloseTo(0, 9);
  });

  it('includes the stack offset in positions', () => {
    const stacked = process({
      hitObjects: ['100,100,1000,2,0,L|240:100,1,140', '100,100,1600,1,0'],
    });
    const lower = sliderAt(stacked, 0);
    expect(lower.stackHeight).toBe(1);
    const offset = -6.4 * (36.48 / 64);
    expectPoint(lower.stackOffset, offset, offset);
    expectPoint(lower.stackedPosition, 100 + offset, 100 + offset);
    expectPoint(lower.stackedEndPosition, 240 + offset, 100 + offset);
    expectPoint(sliderBallPositionAt(lower, 1250), 170 + offset, 100 + offset);
    expectPoint(lower.events.at(-1)!.stackedPosition, 240 + offset, 100 + offset);
    // The unstacked values stay as mapped.
    expectPoint(lower.position, 100, 100);
    expectPoint(lower.endPosition, 240, 100);
  });
});

describe('processBeatmap: formats before v5', () => {
  const options: OsuOptions = {
    events: ['2,5000,6000'],
    timingPoints: ['1000,500,4,1,0,100,1,0', '3000,-50,4,1,0,100,0,0'],
    hitObjects: [
      '100,100,1000,1,0',
      '100,200,2976,2,0,L|240:200,1,140',
      '100,300,3000,2,0,L|240:300,1,140',
      '256,192,7000,12,0,9000',
    ],
  };

  it('adds 24 ms to every time', () => {
    const beatmap = process({ ...options, version: 4 });
    expect(beatmap.timeOffset).toBe(24);
    expect(beatmap.hitObjects.map((object) => object.time)).toEqual([1024, 3000, 3024, 7024]);
    expect(beatmap.hitObjects[3]!.endTime).toBe(9024);
    expect(beatmap.breaks).toEqual([{ startTime: 5024, endTime: 6024 }]);
    expect(beatmap.timing.timing[0]!.time).toBe(1024);
    expect(beatmap.timing.sliderVelocityAt(3023)).toBe(1);
    expect(beatmap.timing.sliderVelocityAt(3024)).toBe(2);
  });

  it('shifts objects and timing points together', () => {
    const beatmap = process({ ...options, version: 4 });
    // The slider at file time 2976 lands on 3000 but the green line moved to 3024.
    expect(sliderAt(beatmap, 1).duration).toBeCloseTo(500, 9);
    expect(sliderAt(beatmap, 1).endTime).toBeCloseTo(3500, 9);
    expect(sliderAt(beatmap, 2).duration).toBeCloseTo(250, 9);
    expect(sliderAt(beatmap, 2).events.at(-1)!.time).toBeCloseTo(3024 + 250 - 36, 9);
  });

  it('leaves v5 and later untouched', () => {
    for (const version of [5, 14]) {
      const beatmap = process({ ...options, version });
      expect(beatmap.timeOffset).toBe(0);
      expect(beatmap.hitObjects.map((object) => object.time)).toEqual([1000, 2976, 3000, 7000]);
      expect(beatmap.breaks).toEqual([{ startTime: 5000, endTime: 6000 }]);
      expect(sliderAt(beatmap, 1).duration).toBeCloseTo(500, 9);
    }
  });

  it('keeps the parser output at file values', () => {
    const parsed = parseBeatmap(osu({ ...options, version: 4 }));
    processBeatmap(parsed);
    expect(parsed.hitObjects[0]!.time).toBe(1000);
    expect(parsed.timingPoints[0]!.time).toBe(1000);
  });
});

describe('processBeatmap: stacking', () => {
  it('offsets stacked circles by -6.4 x (radius / 64) per level', () => {
    const beatmap = process({
      hitObjects: ['100,100,1000,1,0', '100,100,1100,1,0', '100,100,1200,1,0', '300,300,1300,1,0'],
    });
    expect(beatmap.hitObjects.map((object) => object.stackHeight)).toEqual([2, 1, 0, 0]);
    const offset = -6.4 * (36.48 / 64);
    expectPoint(beatmap.hitObjects[0]!.stackedPosition, 100 + 2 * offset, 100 + 2 * offset);
    expectPoint(beatmap.hitObjects[1]!.stackedPosition, 100 + offset, 100 + offset);
    expect(beatmap.hitObjects[2]!.stackedPosition).toEqual({ x: 100, y: 100 });
    expect(beatmap.hitObjects[0]!.position).toEqual({ x: 100, y: 100 });
  });

  it('uses preempt x StackLeniency as the time limit', () => {
    // AR 9 -> 600 ms; leniency 0.5 -> 300 ms.
    const within = process({ hitObjects: ['100,100,1000,1,0', '100,100,1300,1,0'] });
    expect(within.hitObjects.map((object) => object.stackHeight)).toEqual([1, 0]);
    const beyond = process({ hitObjects: ['100,100,1000,1,0', '100,100,1301,1,0'] });
    expect(beyond.hitObjects.map((object) => object.stackHeight)).toEqual([0, 0]);
    const lenient = process({
      general: ['StackLeniency: 1'],
      hitObjects: ['100,100,1000,1,0', '100,100,1600,1,0'],
    });
    expect(lenient.hitObjects.map((object) => object.stackHeight)).toEqual([1, 0]);
  });

  it('pushes a circle on a slider end down-right', () => {
    const beatmap = process({
      hitObjects: ['100,100,1000,2,0,L|240:100,1,140', '240,100,1700,1,0'],
    });
    expect(beatmap.hitObjects.map((object) => object.stackHeight)).toEqual([0, -1]);
    const offset = 6.4 * (36.48 / 64);
    expectPoint(beatmap.hitObjects[1]!.stackedPosition, 240 + offset, 100 + offset);
  });

  it('does not stack a circle on the far end of a slider that returned to its head', () => {
    const beatmap = process({
      hitObjects: ['100,100,1000,2,0,L|240:100,2,140', '240,100,2200,1,0', '100,100,2300,1,0'],
    });
    expect(beatmap.hitObjects.map((object) => object.stackHeight)).toEqual([0, 0, -1]);
  });

  it('uses the truncated preempt for the time limit', () => {
    // AR 9.6 -> 509 ms (not 510); leniency 1. The slider branch compares
    // exact start times, so 509.5 ms is too far apart.
    const options = {
      general: ['StackLeniency: 1'],
      difficulty: ['CircleSize:4', 'ApproachRate:9.6', 'SliderMultiplier:1.4', 'SliderTickRate:1'],
    };
    const apart = process({
      ...options,
      hitObjects: ['100,100,1000,1,0', '100,100,1509.5,2,0,L|240:100,1,140'],
    });
    expect(apart.hitObjects.map((object) => object.stackHeight)).toEqual([0, 0]);
    const within = process({
      ...options,
      hitObjects: ['100,100,1000,1,0', '100,100,1509,2,0,L|240:100,1,140'],
    });
    expect(within.hitObjects.map((object) => object.stackHeight)).toEqual([1, 0]);
  });

  it('never moves a spinner, even when the old algorithm gives it a height', () => {
    const beatmap = process({
      version: 5,
      hitObjects: ['256,192,1000,12,0,1100', '256,192,1200,1,0'],
    });
    const spinner = beatmap.hitObjects[0]!;
    expect(spinner.stackHeight).toBe(1);
    expect(spinner.stackOffset).toEqual({ x: 0, y: 0 });
    expect(spinner.stackedPosition).toEqual({ x: 256, y: 192 });
    expect(spinner.stackedEndPosition).toEqual({ x: 256, y: 192 });
  });

  it('uses the old algorithm before format v6', () => {
    const hitObjects = ['100,100,1000,2,0,L|240:100,2,140', '240,100,2200,1,0'];
    // Old: the far end of the path counts although the slider ends on its head.
    expect(
      process({ version: 5, hitObjects }).hitObjects.map((object) => object.stackHeight),
    ).toEqual([0, -1]);
    expect(
      process({ version: 6, hitObjects }).hitObjects.map((object) => object.stackHeight),
    ).toEqual([0, 0]);
  });
});

describe('processBeatmap: combos', () => {
  it('numbers objects and tracks colours through new combos, skips and spinners', () => {
    const beatmap = process({
      hitObjects: [
        '10,10,1000,1,0', // first object: forced new combo
        '20,10,1100,1,0',
        '30,10,1200,5,0', // new combo
        '40,10,1300,2,0,L|110:10,1,70',
        '50,10,2000,37,0', // new combo, skip 2 (4 + 32 + 1)
        '256,192,3000,12,0,4000', // spinner flagged new combo
        '60,10,5000,1,0', // forced after spinner
        '70,10,5100,1,0',
      ],
    });
    const objects = beatmap.hitObjects;
    expect(objects.map((object) => object.newCombo)).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
    ]);
    expect(objects.map((object) => object.comboNumber)).toEqual([1, 2, 1, 2, 1, 2, 1, 2]);
    expect(objects.map((object) => object.comboColourIndex)).toEqual([1, 1, 2, 2, 5, 5, 6, 6]);
    expect(objects.map((object) => object.lastInCombo)).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });
});

describe('processBeatmap: combos after breaks', () => {
  it('starts a new combo on the first object after a break', () => {
    const beatmap = process({
      events: ['2,2000,5000'],
      hitObjects: ['10,10,1000,1,0', '20,10,1100,1,0', '30,10,6000,1,0', '40,10,6100,1,0'],
    });
    expect(beatmap.hitObjects.map((object) => object.comboNumber)).toEqual([1, 2, 1, 2]);
    expect(beatmap.hitObjects.map((object) => object.comboColourIndex)).toEqual([1, 1, 2, 2]);
    expect(beatmap.hitObjects.map((object) => object.newCombo)).toEqual([true, false, true, false]);
  });

  it('compares against break times shifted like the objects before v5', () => {
    // File times: break ends at 5000, object at 5000 -> both shifted, not after the break.
    const beatmap = process({
      version: 4,
      events: ['2,2000,5000'],
      hitObjects: ['10,10,1000,1,0', '30,10,5000,1,0', '40,10,5001,1,0'],
    });
    expect(beatmap.hitObjects.map((object) => object.newCombo)).toEqual([true, false, true]);
  });
});

describe('processBeatmap: output', () => {
  it('shares no position objects between hit objects or fields', () => {
    const beatmap = process({
      hitObjects: ['256,192,1000,12,0,2000', '256,192,3000,12,0,4000', '100,100,5000,1,0'],
    });
    const [first, second, circle] = beatmap.hitObjects;
    expect(first!.position).not.toBe(second!.position);
    expect(first!.position).not.toBe(first!.endPosition);
    expect(first!.position).not.toBe(first!.stackedPosition);
    expect(circle!.position).not.toBe(circle!.endPosition);
    expect(circle!.position).not.toBe(circle!.stackedPosition);
    expect(circle!.endPosition).not.toBe(circle!.stackedEndPosition);
  });

  it('exposes kiai time through the timing lookup', () => {
    const beatmap = process({
      timingPoints: ['0,500,4,1,0,100,1,0', '2000,-100,4,1,0,100,0,1'],
      hitObjects: ['100,100,1000,1,0'],
    });
    expect(beatmap.timing.kiaiAt(1000)).toBe(false);
    expect(beatmap.timing.kiaiAt(2000)).toBe(true);
  });
});
