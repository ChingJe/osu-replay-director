import { beforeAll, describe, expect, it } from 'vitest';
import {
  HitSoundFlags,
  SampleSet,
  parseBeatmap,
  processBeatmap,
  sliderBallAngleAt,
  sliderBallPositionAt,
  sliderProgressAt,
  sliderReverseArrowAngle,
  sliderStackedPositionAtProgress,
} from '../src/index.ts';
import type { HitObject, ProcessedBeatmap, Slider, Vec2 } from '../src/index.ts';
import { REAL_MAP_OSZ, describeWithRealMap } from './local-files.ts';
import { readZipTextEntries } from './zip-reader.ts';

interface OsuOptions {
  version?: number;
  general?: string[];
  difficulty?: string[];
  events?: string[];
  timingPoints?: string[];
  colours?: string[];
  hitObjects: string[];
}

/** Builds `.osu` text: 120 BPM, SliderMultiplier 1.4, tick rate 1, CS 4, AR 9, OD 8 by default. */
function osu(options: OsuOptions): string {
  return [
    `osu file format v${options.version ?? 14}`,
    '[General]',
    ...(options.general ?? ['StackLeniency: 0.5']),
    '[Difficulty]',
    ...(options.difficulty ?? [
      'HPDrainRate:6',
      'CircleSize:4',
      'OverallDifficulty:8',
      'ApproachRate:9',
      'SliderMultiplier:1.4',
      'SliderTickRate:1',
    ]),
    '[Events]',
    ...(options.events ?? []),
    '[TimingPoints]',
    ...(options.timingPoints ?? ['0,500,4,1,0,100,1,0']),
    '[Colours]',
    ...(options.colours ?? []),
    '[HitObjects]',
    ...options.hitObjects,
  ].join('\n');
}

function process(options: OsuOptions): ProcessedBeatmap {
  return processBeatmap(parseBeatmap(osu(options)));
}

function sliderAt(beatmap: ProcessedBeatmap, index: number): Slider {
  const object = beatmap.hitObjects[index]!;
  if (object.kind !== 'slider') throw new Error(`Object ${index} is a ${object.kind}`);
  return object;
}

function expectPoint(actual: Vec2, x: number, y: number, digits = 6): void {
  expect(actual.x).toBeCloseTo(x, digits);
  expect(actual.y).toBeCloseTo(y, digits);
}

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

describe('processBeatmap: hit sounds', () => {
  function sounds(options: OsuOptions): readonly HitObject[] {
    return process(options).hitObjects;
  }

  it('inherits sample set, index and volume from the timing point', () => {
    const [circle] = sounds({
      timingPoints: ['0,500,4,2,3,60,1,0'],
      hitObjects: ['100,100,1000,1,8,0:0:0:0:'],
    });
    expect(circle!.hitSound).toEqual({
      hitSound: HitSoundFlags.Clap,
      normalSet: SampleSet.Soft,
      additionSet: SampleSet.Soft,
      index: 3,
      volume: 60,
      filename: '',
    });
  });

  it("prefers the object's own settings", () => {
    const [circle] = sounds({
      timingPoints: ['0,500,4,2,3,60,1,0'],
      hitObjects: ['100,100,1000,1,2,3:1:5:25:custom.wav'],
    });
    expect(circle!.hitSound).toEqual({
      hitSound: HitSoundFlags.Whistle,
      normalSet: SampleSet.Drum,
      additionSet: SampleSet.Normal,
      index: 5,
      volume: 25,
      filename: 'custom.wav',
    });
  });

  it('uses the normal set for additions when no addition set is given', () => {
    const [circle] = sounds({
      timingPoints: ['0,500,4,2,0,60,1,0'],
      hitObjects: ['100,100,1000,1,4,3:0:0:0:'],
    });
    expect(circle!.hitSound).toMatchObject({
      normalSet: SampleSet.Drum,
      additionSet: SampleSet.Drum,
    });
  });

  it('falls back to the beatmap sample set, then to normal', () => {
    const timingPoints = ['0,500,4,0,0,100,1,0'];
    const hitObjects = ['100,100,1000,1,0,0:0:0:0:'];
    const [withDefault] = sounds({
      general: ['SampleSet: Drum'],
      timingPoints,
      hitObjects,
    });
    expect(withDefault!.hitSound.normalSet).toBe(SampleSet.Drum);
    const [withoutDefault] = sounds({ general: ['SampleSet: None'], timingPoints, hitObjects });
    expect(withoutDefault!.hitSound.normalSet).toBe(SampleSet.Normal);
  });

  it('follows timing point changes over time', () => {
    const objects = sounds({
      timingPoints: ['0,500,4,1,0,100,1,0', '2000,-100,4,2,1,50,0,0'],
      hitObjects: ['100,100,1000,1,0', '200,100,2000,1,0'],
    });
    expect(objects[0]!.hitSound).toMatchObject({
      normalSet: SampleSet.Normal,
      index: 0,
      volume: 100,
    });
    expect(objects[1]!.hitSound).toMatchObject({ normalSet: SampleSet.Soft, index: 1, volume: 50 });
  });

  it('applies a timing point up to 5 ms after the object, like stable', () => {
    const timingPoints = ['0,500,4,1,0,100,1,0', '2005,-100,4,2,0,50,0,0'];
    const [onTime] = sounds({ timingPoints, hitObjects: ['100,100,2000,1,0'] });
    expect(onTime!.hitSound.normalSet).toBe(SampleSet.Soft);
    const [early] = sounds({ timingPoints, hitObjects: ['100,100,1999,1,0'] });
    expect(early!.hitSound.normalSet).toBe(SampleSet.Normal);
  });

  it('resolves a spinner at its end time', () => {
    const [spinner] = sounds({
      timingPoints: ['0,500,4,1,0,100,1,0', '3000,-100,4,2,0,50,0,0'],
      hitObjects: ['256,192,1000,12,4,3000'],
    });
    expect(spinner!.hitSound).toMatchObject({
      hitSound: HitSoundFlags.Finish,
      normalSet: SampleSet.Soft,
      volume: 50,
    });
  });

  it('resolves each slider edge against the timing point at its own time', () => {
    const beatmap = process({
      timingPoints: [
        '0,500,4,1,0,100,1,0',
        '1500,-100,4,2,2,70,0,0', // at the repeat
        '2000,-100,4,3,0,40,0,0', // at the tail
      ],
      hitObjects: ['100,100,1000,2,0,L|240:100,2,140,2|8|4,0:0|0:1|2:0,0:0:0:0:'],
    });
    const slider = sliderAt(beatmap, 0);
    expect(slider.edgeSounds).toEqual([
      {
        hitSound: HitSoundFlags.Whistle,
        normalSet: SampleSet.Normal,
        additionSet: SampleSet.Normal,
        index: 0,
        volume: 100,
        filename: '',
      },
      {
        hitSound: HitSoundFlags.Clap,
        normalSet: SampleSet.Soft,
        additionSet: SampleSet.Normal,
        index: 2,
        volume: 70,
        filename: '',
      },
      {
        hitSound: HitSoundFlags.Finish,
        normalSet: SampleSet.Soft,
        additionSet: SampleSet.Soft,
        index: 0,
        volume: 40,
        filename: '',
      },
    ]);
    // The body uses the slider's own sound and the timing point at its start.
    expect(slider.hitSound).toMatchObject({
      hitSound: 0,
      normalSet: SampleSet.Normal,
      index: 0,
      volume: 100,
    });
  });

  it("gives edges the slider's own sound and sets when none are listed", () => {
    const slider = sliderAt(
      process({ hitObjects: ['100,100,1000,2,2,L|240:100,2,140,,,2:3:0:0:'] }),
      0,
    );
    expect(slider.edgeSounds).toHaveLength(3);
    for (const edge of slider.edgeSounds) {
      expect(edge).toMatchObject({
        hitSound: HitSoundFlags.Whistle,
        normalSet: SampleSet.Soft,
        additionSet: SampleSet.Drum,
      });
    }
    expect(slider.hitSound).toMatchObject({
      hitSound: HitSoundFlags.Whistle,
      normalSet: SampleSet.Soft,
      additionSet: SampleSet.Drum,
    });
  });

  it("ignores index, volume and filename in a slider's sample settings, like stable", () => {
    const slider = sliderAt(
      process({
        timingPoints: ['0,500,4,1,1,80,1,0'],
        hitObjects: ['100,100,1000,2,0,L|240:100,1,140,0|0,0:0|0:0,0:0:7:30:custom.wav'],
      }),
      0,
    );
    for (const sound of [slider.hitSound, ...slider.edgeSounds]) {
      expect(sound).toMatchObject({ index: 1, volume: 80, filename: '' });
    }
  });
});

describeWithRealMap('processBeatmap: local real map (local data)', () => {
  const byVersion = new Map<string, ProcessedBeatmap>();
  const declaredLengths = new Map<string, number[]>();

  beforeAll(async () => {
    const files = await readZipTextEntries(REAL_MAP_OSZ!, (name) =>
      name.endsWith('.osu'),
    );
    for (const text of files.values()) {
      const parsed = parseBeatmap(text);
      byVersion.set(parsed.metadata.version, processBeatmap(parsed));
      declaredLengths.set(
        parsed.metadata.version,
        parsed.hitObjects.flatMap((object) => (object.kind === 'slider' ? [object.length] : [])),
      );
    }
  });

  // Max combo reported by rosu-pp-js for each difficulty.
  it.each([
    ['Normal', 656],
    ["MapperA's Hard", 985],
    ["MapperB's Insane", 1242],
    ["MapperD's Special", 1658],
    ["MapperC's DiffC", 1714],
    ['DiffD', 1925],
  ])('%s has max combo %d', (version, maxCombo) => {
    const beatmap = byVersion.get(version)!;
    expect(beatmap.maxCombo).toBe(maxCombo);

    let counted = 0;
    for (const object of beatmap.hitObjects) {
      if (object.kind !== 'slider') {
        counted += 1;
        continue;
      }
      const kinds = object.events.map((event) => event.kind);
      expect(kinds.filter((kind) => kind === 'head')).toHaveLength(1);
      expect(kinds.filter((kind) => kind === 'tail')).toHaveLength(1);
      expect(kinds.filter((kind) => kind === 'repeat')).toHaveLength(object.slides - 1);
      counted += kinds.length;
    }
    expect(counted).toBe(maxCombo);
  });

  it('gives every slider a path of its declared length', () => {
    for (const [version, beatmap] of byVersion) {
      const sliders = beatmap.hitObjects.filter((object) => object.kind === 'slider');
      const lengths = declaredLengths.get(version)!;
      expect(sliders).toHaveLength(lengths.length);
      sliders.forEach((slider, i) => {
        const { points, cumulativeLength, length } = slider.path;
        expect(length).toBe(lengths[i]);
        expect(points.length).toBeGreaterThanOrEqual(2);
        expect(cumulativeLength).toHaveLength(points.length);

        // The vertices really add up to that length, and distances only grow.
        let total = 0;
        for (let p = 1; p < points.length; p++) {
          total += Math.hypot(points[p]!.x - points[p - 1]!.x, points[p]!.y - points[p - 1]!.y);
          expect(cumulativeLength[p]!).toBeGreaterThanOrEqual(cumulativeLength[p - 1]!);
        }
        expect(total).toBeCloseTo(length, 6);
      });
    }
  });

  it('draws every slider at least as long as its declared length before fitting', () => {
    // The editor snaps the declared length down to the beat grid, so the curve
    // drawn by the control points is trimmed, never stretched by more than a
    // few pixels. A curve that comes out much too short would be a path bug.
    for (const beatmap of byVersion.values()) {
      const excess = beatmap.hitObjects
        .filter((object) => object.kind === 'slider')
        .map((slider) => slider.path.calculatedLength - slider.path.length)
        .sort((a, b) => a - b);
      expect(excess[0]!).toBeGreaterThan(-8);
      expect(excess[Math.floor(excess.length / 2)]!).toBeLessThan(30);
    }
  });

  it('produces finite positions and consistent times', () => {
    for (const beatmap of byVersion.values()) {
      const finite = (point: Vec2): boolean => Number.isFinite(point.x) && Number.isFinite(point.y);
      beatmap.hitObjects.forEach((object, index) => {
        expect(object.index).toBe(index);
        expect(finite(object.position) && finite(object.endPosition)).toBe(true);
        expect(finite(object.stackedPosition) && finite(object.stackedEndPosition)).toBe(true);
        expect(Number.isFinite(object.time) && Number.isFinite(object.endTime)).toBe(true);
        expect(object.endTime).toBeGreaterThanOrEqual(object.time);
        if (index > 0) {
          expect(object.time).toBeGreaterThanOrEqual(beatmap.hitObjects[index - 1]!.time);
        }
        if (object.kind !== 'slider') return;

        expect(object.path.points.every(finite)).toBe(true);
        expect(object.duration).toBeGreaterThan(0);
        expect(object.spanDuration * object.slides).toBeCloseTo(object.duration, 6);
        expect(object.velocity).toBeGreaterThan(0);
        expect(object.edgeSounds).toHaveLength(object.slides + 1);
        expect(object.tailJudgeTime).toBeLessThan(object.endTime);
        expect(object.tailJudgeTime).toBeGreaterThanOrEqual(object.time + object.duration / 2);

        let previous = -Infinity;
        for (const event of object.events) {
          expect(finite(event.stackedPosition)).toBe(true);
          expect(event.time).toBeGreaterThanOrEqual(previous);
          expect(event.time).toBeGreaterThanOrEqual(object.time);
          expect(event.time).toBeLessThanOrEqual(object.endTime);
          previous = event.time;
        }
        // Positions stay within a generous margin of the playfield.
        for (const point of object.path.points) {
          expect(Math.abs(object.position.x + point.x - 256)).toBeLessThan(600);
          expect(Math.abs(object.position.y + point.y - 192)).toBeLessThan(600);
        }
      });
    }
  });

  it('keeps stack heights plausible', () => {
    for (const beatmap of byVersion.values()) {
      const offsetPerLevel = -6.4 * (beatmap.difficulty.radius / 64);
      let stacked = 0;
      for (const object of beatmap.hitObjects) {
        expect(Number.isInteger(object.stackHeight)).toBe(true);
        expect(Math.abs(object.stackHeight)).toBeLessThanOrEqual(10);
        if (object.kind === 'spinner') expect(object.stackHeight).toBe(0);
        if (object.stackHeight !== 0) stacked += 1;
        expect(object.stackedPosition.x - object.position.x).toBeCloseTo(
          object.stackHeight * offsetPerLevel,
          9,
        );
        expect(object.stackedPosition.y - object.position.y).toBeCloseTo(
          object.stackHeight * offsetPerLevel,
          9,
        );
      }
      // Stacks exist but are the exception.
      expect(stacked).toBeGreaterThan(0);
      expect(stacked).toBeLessThan(beatmap.hitObjects.length / 2);
    }
  });

  it('restarts combo numbers on every new combo', () => {
    for (const beatmap of byVersion.values()) {
      const objects = beatmap.hitObjects;
      expect(objects[0]!.newCombo).toBe(true);
      expect(objects.at(-1)!.lastInCombo).toBe(true);
      objects.forEach((object, index) => {
        const previous = objects[index - 1];
        if (object.newCombo) {
          expect(object.comboNumber).toBe(1);
          if (previous) {
            expect(previous.lastInCombo).toBe(true);
            expect(object.comboColourIndex).toBeGreaterThan(previous.comboColourIndex);
          }
        } else if (previous) {
          expect(object.comboNumber).toBe(previous.comboNumber + 1);
          expect(object.comboColourIndex).toBe(previous.comboColourIndex);
          expect(previous.lastInCombo).toBe(false);
        }
        if (previous?.kind === 'spinner' && object.kind !== 'spinner') {
          expect(object.newCombo).toBe(true);
        }
        expect(object.comboNumber).toBeLessThanOrEqual(30);
      });
    }
  });

  it('resolves every hit sound to concrete values', () => {
    for (const beatmap of byVersion.values()) {
      for (const object of beatmap.hitObjects) {
        const all =
          object.kind === 'slider' ? [object.hitSound, ...object.edgeSounds] : [object.hitSound];
        for (const sound of all) {
          expect([1, 2, 3]).toContain(sound.normalSet);
          expect([1, 2, 3]).toContain(sound.additionSet);
          expect(sound.volume).toBeGreaterThanOrEqual(0);
          expect(sound.volume).toBeLessThanOrEqual(100);
          expect(sound.index).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});
