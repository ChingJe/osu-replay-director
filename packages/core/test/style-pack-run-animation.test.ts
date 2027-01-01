import { describe, expect, it } from 'vitest';
import { compilePack } from '../src/style-packs/run/program.ts';
import {
  cubicBezier,
  inBack,
  inOutBack,
  namedEasing,
  outBack,
  steps,
} from '../src/style-packs/run/easing.ts';
import { PackBeatmap } from '../src/style-packs/run/beatmap-facts.ts';
import { makeMap } from './game-helpers.ts';
import { buildPackPlayData, transitionLag } from '../src/style-packs/run/play-data.ts';
import type { ValueTrack } from '../src/style-packs/run/play-data.ts';
import { frameOf, only, packWith, playData } from './style-pack-run-fixtures.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import type { KeyRecord } from '../src/hud/key-record.ts';

const POP = {
  keyframes: { pop: { '50%': { scale: 2 } } },
  root: [
    {
      type: 'rect',
      width: 10,
      height: 10,
      fill: '#ffffff',
      animations: [{ keyframes: 'pop', on: 'combo.increase', duration: '100ms', easing: 'linear' }],
    },
  ],
};

const scaleAt = (
  time: number,
  events: Record<string, { time: number; data: Record<string, number> }[]> = {},
  rate = 1,
): number =>
  only(frameOf(packWith(POP, 'combo'), { time, play: playData(events, {}, rate) }), 'rect').scaleX;

describe('animations as a function of the play time', () => {
  it("runs from the latest event: the node's own value at the ends, the keyframe in the middle", () => {
    const events = { 'combo.increase': [{ time: 1000, data: { value: 1 } }] };
    expect(scaleAt(900, events)).toBe(1);
    expect(scaleAt(1000, events)).toBeCloseTo(1);
    expect(scaleAt(1025, events)).toBeCloseTo(1.5);
    expect(scaleAt(1050, events)).toBeCloseTo(2);
    expect(scaleAt(1075, events)).toBeCloseTo(1.5);
    expect(scaleAt(1100, events)).toBe(1);
    expect(scaleAt(5000, events)).toBe(1);
  });

  it('starts again at a new event instead of adding to the old one', () => {
    const events = {
      'combo.increase': [
        { time: 1000, data: { value: 1 } },
        { time: 1030, data: { value: 2 } },
      ],
    };
    // 30 ms after the first event it would be at 1.6; the second one starts from 1.
    expect(scaleAt(1030, events)).toBeCloseTo(1);
    expect(scaleAt(1055, events)).toBeCloseTo(1.5);
  });

  it('gives the same frame at a time however it is reached', () => {
    const events = { 'combo.increase': [{ time: 1000, data: { value: 1 } }] };
    const first = scaleAt(1040, events);
    for (const other of [0, 2000, 1010, 1099, 1040, 500]) scaleAt(other, events);
    expect(scaleAt(1040, events)).toBe(first);
  });

  it('counts durations in real ms: a 100 ms pop lasts 150 beatmap ms at 1.5x', () => {
    const events = { 'combo.increase': [{ time: 1000, data: { value: 1 } }] };
    expect(scaleAt(1075, events, 1.5)).toBeCloseTo(2);
    expect(scaleAt(1149, events, 1.5)).toBeCloseTo(1.01, 1);
    expect(scaleAt(1150, events, 1.5)).toBe(1);
  });

  it("interpolates colours and reads the event's data and the pack's parameters", () => {
    const manifest = packWith(
      {
        params: [{ key: 'tone', kind: 'colour', label: 'Tone', default: '#0000ff' }],
        keyframes: {
          fade: {
            '0%': { fill: '#ff0000', x: 'event.lost' },
            '100%': { fill: 'var(--tone)' },
          },
        },
        root: [
          {
            type: 'rect',
            width: 4,
            height: 4,
            fill: '#00ff00',
            animations: [
              { keyframes: 'fade', on: 'combo.break', duration: '200ms', easing: 'linear' },
            ],
          },
        ],
      },
      'combo',
    );
    const play = playData({ 'combo.break': [{ time: 0, data: { lost: 42 } }] });
    const tone = { kind: 'colour', r: 0, g: 0, b: 255, a: 1 } as const;
    const node = only(frameOf(manifest, { time: 100, play, params: { tone } }), 'rect');
    expect(node.fill).toMatchObject({ r: 127.5, g: 0, b: 127.5 });
    expect(node.x).toBeCloseTo(21);
  });

  it('applies the easing between each pair of keyframes, and the later animation wins', () => {
    const manifest = packWith(
      {
        keyframes: { a: { '100%': { x: 100 } }, b: { '100%': { x: 10 } } },
        root: [
          {
            type: 'rect',
            width: 4,
            height: 4,
            fill: '#ffffff',
            animations: [
              { keyframes: 'a', on: 'combo.increase', duration: '100ms', easing: 'in-quad' },
              { keyframes: 'b', on: 'combo.increase', duration: '100ms', easing: 'linear' },
            ],
          },
        ],
      },
      'combo',
    );
    const play = playData({ 'combo.increase': [{ time: 0, data: { value: 1 } }] });
    expect(only(frameOf(manifest, { time: 50, play }), 'rect').x).toBeCloseTo(5);
  });

  it('loops a condition animation on the play time, and does not run it when false', () => {
    const manifest = packWith(
      {
        params: [{ key: 'pulse', kind: 'boolean', label: 'Pulse', default: true }],
        keyframes: { glow: { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
        root: [
          {
            type: 'rect',
            width: 4,
            height: 4,
            fill: '#ffffff',
            animations: [
              {
                keyframes: 'glow',
                while: 'var(--pulse) and hp < 0.3',
                duration: '1s',
                easing: 'linear',
              },
            ],
          },
        ],
      },
      'health',
    );
    const opacity = (time: number, hp: number, pulse = true): number =>
      only(frameOf(manifest, { time, params: { pulse }, values: { hp } }), 'rect').opacity;
    expect(opacity(250, 0.2)).toBeCloseTo(0.25);
    expect(opacity(1250, 0.2)).toBeCloseTo(0.25);
    expect(opacity(250, 0.9)).toBe(1);
    expect(opacity(250, 0.2, false)).toBe(1);
  });

  it('plays an animation a number of times, or until the next event', () => {
    const manifest = packWith(
      {
        keyframes: { grow: { '0%': { x: 0 }, '100%': { x: 10 } } },
        root: [
          {
            type: 'rect',
            width: 4,
            height: 4,
            fill: '#ffffff',
            animations: [
              {
                keyframes: 'grow',
                on: 'combo.increase',
                duration: '100ms',
                easing: 'linear',
                iterations: 2,
              },
            ],
          },
        ],
      },
      'combo',
    );
    const play = playData({ 'combo.increase': [{ time: 0, data: { value: 1 } }] });
    const x = (time: number): number => only(frameOf(manifest, { time, play }), 'rect').x;
    expect(x(50)).toBeCloseTo(5);
    expect(x(150)).toBeCloseTo(5);
    expect(x(250)).toBe(0);
  });

  it("delays the start by the animation's delay", () => {
    const manifest = packWith(
      {
        keyframes: { grow: { '0%': { x: 0 }, '100%': { x: 10 } } },
        root: [
          {
            type: 'rect',
            width: 4,
            height: 4,
            x: 3,
            fill: '#ffffff',
            animations: [
              {
                keyframes: 'grow',
                on: 'combo.increase',
                duration: '100ms',
                delay: '50ms',
                easing: 'linear',
              },
            ],
          },
        ],
      },
      'combo',
    );
    const play = playData({ 'combo.increase': [{ time: 0, data: { value: 1 } }] });
    const x = (time: number): number => only(frameOf(manifest, { time, play }), 'rect').x;
    expect(x(25)).toBe(3);
    expect(x(100)).toBeCloseTo(5);
  });
});

describe('easing curves', () => {
  it('reaches the ends and follows the named curves', () => {
    for (const name of [
      'linear',
      'ease',
      'ease-in',
      'ease-out',
      'ease-in-out',
      'out-quad',
      'out-cubic',
      'out-quint',
      'in-back',
      'out-back',
      'in-out-back',
      'out-elastic',
      'in-quad',
    ]) {
      const easing = namedEasing(name)!;
      expect(easing(0)).toBeCloseTo(0, 5);
      expect(easing(1)).toBeCloseTo(1, 5);
    }
    expect(namedEasing('out-quad')!(0.5)).toBeCloseTo(0.75);
    expect(namedEasing('out-cubic')!(0.5)).toBeCloseTo(0.875);
    expect(namedEasing('out-back')!(0.5)).toBeGreaterThan(1);
    expect(namedEasing('constructor')).toBeUndefined();
    expect(cubicBezier(0.25, 0.1, 0.25, 1)(0.5)).toBeCloseTo(0.8024, 3);
    expect(steps(4)(0.3)).toBe(0.25);
    expect(steps(4)(1)).toBe(1);
  });
});

/** The back curve of the card scenes' renderer, written as it is there (overshoot 1.5). */
function sceneBackOut(u: number): number {
  const c = 1.5;
  return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
}

describe('the back curves with an overshoot of their own', () => {
  it('out-back(1.5) is the card scenes’ curve bit for bit over a dense grid', () => {
    const easing = outBack(1.5);
    for (let i = 0; i <= 2000; i++) {
      const t = i / 2000;
      expect(easing(t)).toBe(sceneBackOut(t));
    }
    // The odd points between the grid's, where the last digit is easiest to lose.
    for (let i = 0; i < 2000; i++)
      expect(easing(i * 0.000_517_3)).toBe(sceneBackOut(i * 0.000_517_3));
  });

  it('the bare names are the overshoot 1.70158, and the curves reach the ends', () => {
    for (const [name, make] of [
      ['in-back', inBack],
      ['out-back', outBack],
      ['in-out-back', inOutBack],
    ] as const) {
      for (let i = 0; i <= 100; i++)
        expect(namedEasing(name)!(i / 100)).toBe(make(1.70158)(i / 100));
      for (const overshoot of [0, 0.5, 1.5, 4, 10]) {
        expect(make(overshoot)(0)).toBeCloseTo(0, 12);
        expect(make(overshoot)(1)).toBeCloseTo(1, 12);
      }
    }
  });

  it('in-out-back scales the overshoot by 1.525 and is symmetric', () => {
    expect(inOutBack(1.70158)(0.25)).toBeCloseTo(-0.0996818, 6);
    expect(inOutBack(1.70158)(0.75)).toBeCloseTo(1.0996818, 6);
    expect(inOutBack(1.5)(0.25)).toBeCloseTo(-0.0804688, 6);
    expect(inOutBack(1.5)(0.75)).toBeCloseTo(1.0804688, 6);
  });

  it('go the way their names say, and no overshoot is the plain curve', () => {
    expect(inBack(1.5)(0.2)).toBeLessThan(0);
    expect(outBack(1.5)(0.8)).toBeGreaterThan(1);
    expect(inOutBack(1.5)(0.1)).toBeLessThan(0);
    expect(inOutBack(1.5)(0.9)).toBeGreaterThan(1);
    expect(inOutBack(1.5)(0.5)).toBeCloseTo(0.5, 12);
    expect(outBack(0)(0.5)).toBeCloseTo(0.875, 12);
    expect(inBack(0)(0.5)).toBeCloseTo(0.125, 12);
    expect(outBack(3)(0.8)).toBeGreaterThan(outBack(1)(0.8));
  });
});

describe('transition()', () => {
  const track: ValueTrack = { initial: 1, times: [100, 500], values: [0.5, 0.9] };
  const linear = (t: number): number => t;

  it('glides a step to its new value and passes a later value through', () => {
    expect(transitionLag(track, 50, 200, linear)).toBe(0);
    // Half-way through the step 1 → 0.5 the value is still 0.25 behind.
    expect(transitionLag(track, 200, 200, linear)).toBeCloseTo(-0.25);
    expect(transitionLag(track, 300, 200, linear)).toBeCloseTo(0);
    expect(transitionLag(track, 600, 200, linear)).toBeCloseTo(0.4 * 0.5);
  });

  it('smooths the number a pack reads, from the live value', () => {
    const manifest = packWith(
      {
        vars: { shown: 'transition(hp, 200ms, linear)' },
        root: [{ type: 'text', text: '{fixed(var(--shown), 3)}' }],
      },
      'health',
    );
    const play = playData({}, { hp: track });
    const shown = (time: number, hp: number): string =>
      only(frameOf(manifest, { time, values: { hp }, play }), 'text').text;
    // The live value is the track's, so the shown one is the live value less the lag.
    expect(shown(200, 0.5)).toBe('0.750');
    expect(shown(400, 0.5)).toBe('0.500');
    // A number without a history shows as it is.
    expect(
      only(frameOf(manifest, { time: 200, values: { hp: 0.5 }, play: playData() }), 'text').text,
    ).toBe('0.500');
  });

  it('counts the duration in real ms', () => {
    expect(transitionLag(track, 200, 200 * 1.5, linear)).toBeCloseTo(-0.5 * (1 - 100 / 300));
  });
});

const NO_PLAY = {
  hits: [],
  counts: [],
  combos: [],
  scores: [],
  health: [],
  initialHealth: 1,
  accuracy: [],
  initialAccuracy: 1,
  clockRate: 1,
} as unknown as PlayRecord;

describe('the history built from a play', () => {
  const record = {
    hits: [{ time: 100, offset: -5, result: 300 }],
    counts: [
      { time: 100, counts: { count300: 1, count100: 0, count50: 0, countMiss: 0 } },
      { time: 300, counts: { count300: 1, count100: 0, count50: 0, countMiss: 1 } },
    ],
    combos: [
      { time: 100, value: 1 },
      { time: 200, value: 2 },
      { time: 300, value: 0 },
    ],
    scores: [{ time: 100, value: 300 }],
    health: [{ time: 300, value: 0.8 }],
    initialHealth: 1,
    accuracy: [{ time: 300, value: 0.75 }],
    initialAccuracy: 1,
    clockRate: 1,
  } as unknown as PlayRecord;
  const keys = {
    presses: [
      [{ down: 90, up: 120, count: 1 }],
      [{ down: 250, up: Number.POSITIVE_INFINITY, count: 1 }],
    ],
    other: [[], []],
    labels: ['K1', 'K2'],
  } as unknown as KeyRecord;

  it('has nothing of what the engine judges after the play stopped on a fail', () => {
    const longer: PlayRecord = {
      ...record,
      hits: [...record.hits, { time: 500, offset: 9, result: 50 }],
      scores: [...record.scores, { time: 500, value: 350 }],
    };
    const build = (type: 'failed' | 'markedFailed') =>
      buildPackPlayData({
        record: longer,
        keys,
        beatmap: new PackBeatmap(makeMap({ hitObjects: ['256,192,1000,1,0'] })),
        events: [{ type, time: 200 }],
      });
    const data = build('failed');
    expect(data.lastEvent('miss', 1e9)).toBeNull();
    expect(data.lastEvent('combo.break', 1e9)).toBeNull();
    expect(data.lastEvent('hit', 1e9)).toEqual({ time: 100, data: { result: 300, offset: -5 } });
    for (const [name, value] of [
      ['combo', 2],
      ['combo.max', 2],
      ['score', 300],
      ['accuracy', 1],
      ['hp', 1],
      ['count.miss', 0],
    ] as const) {
      expect(data.valueAt(name, 1e9), name).toBe(value);
    }
    // Neither a hit nor a score of the fail animation is one of the play’s.
    const after = build('failed');
    expect(after.lastEvent('hit', 1e9)?.time).toBe(100);
    expect(after.valueAt('score', 1e9)).toBe(300);
    // An element that reads the website’s data sees the play stop at the same time.
    expect(after.through({} as never).stoppedTime).toBe(200);
    // A glide that runs on past the fail has nothing left to catch up with.
    expect(data.lag('combo', 1000, 100, (t) => t)).toBe(0);
    // A play that goes on after failing is judged to its end.
    expect(build('markedFailed').valueAt('count.miss', 1e9)).toBe(1);
  });

  it('lists what happened and when', () => {
    const data = buildPackPlayData({
      record,
      keys,
      beatmap: new PackBeatmap(makeMap({ hitObjects: ['256,192,1000,1,0'] })),
      events: [{ type: 'failed', time: 400 }],
    });
    expect(data.lastEvent('combo.increase', 250)).toEqual({ time: 200, data: { value: 2 } });
    expect(data.lastEvent('combo.break', 250)).toBeNull();
    expect(data.lastEvent('combo.break', 300)).toEqual({ time: 300, data: { lost: 2 } });
    expect(data.lastEvent('miss', 300)).toEqual({ time: 300, data: {} });
    expect(data.lastEvent('hit', 300)).toEqual({ time: 300, data: { result: 0, offset: null } });
    expect(data.lastEvent('hit', 299)).toEqual({ time: 100, data: { result: 300, offset: -5 } });
    expect(data.lastEvent('key.down', 260)).toEqual({ time: 250, data: { key: 2 } });
    expect(data.lastEvent('key.up', 260)).toEqual({ time: 120, data: { key: 1 } });
    expect(data.since('k1.down', 260)).toBe(170);
    expect(data.since('k1.up', 260)).toBe(140);
    expect(data.since('k2.down', 260)).toBe(10);
    expect(data.since('k2.down', 249)).toBeNull();
    expect(data.lastEvent('fail', 399)).toBeNull();
    expect(data.failTime).toBe(400);
    expect(data.lastEvent('sliderBreak', 1e9)).toBeNull();
    expect(data.lag('hp', 300, 100, (t) => t)).toBeCloseTo(-0.2);
    expect(data.lag('unknown', 300, 100, (t) => t)).toBe(0);
    expect(data.lag('accuracy', 300, 100, (t) => t)).toBeCloseTo(-0.25);
    expect(data.lag('combo.max', 300, 100, (t) => t)).toBeCloseTo(0);
    expect(data.lag('k2.count', 300, 100, (t) => t)).toBeCloseTo(0.5);
  });
});

describe('how long ago a key moved', () => {
  it('is in real ms, of its last press or release, of presses that are not counted too', () => {
    const presses = [
      { down: 0, up: 150, count: 0 },
      { down: 600, up: 900, count: 0 },
    ];
    const play = buildPackPlayData({
      record: { ...NO_PLAY, clockRate: 1.5 },
      keys: { presses: [presses, []], other: [[], []], labels: ['K1', 'K2'], used: [] },
      beatmap: new PackBeatmap(makeMap({ hitObjects: ['256,192,1000,1,0'] })),
      events: [],
    });
    expect(play.since('k1.down', 450)).toBe(300);
    expect(play.since('k1.up', 450)).toBe(200);
    expect(play.since('k1.down', 1200)).toBe(400);
    expect(play.since('k1.up', 1200)).toBe(200);
    expect(play.since('k2.down', 1200)).toBeNull();
    expect(play.since('k2.up', 1200)).toBeNull();
  });
});

describe('what transition() accepts', () => {
  it('smooths the values that change in steps and refuses those that change continuously', () => {
    for (const name of [
      'hp',
      'combo',
      'combo.max',
      'score',
      'pp',
      'pp.fcNow',
      'accuracy',
      'count.miss',
      'k1.count',
    ]) {
      expect(() =>
        packWith(
          {
            vars: { shown: `transition(${name}, 100ms, linear)` },
            root: [{ type: 'text', text: '{var(--shown)}' }],
          },
          'health',
        ),
      ).not.toThrow();
    }
    expect(() =>
      packWith(
        {
          vars: { shown: 'transition(progress, 100ms, linear)' },
          root: [{ type: 'text', text: '{var(--shown)}' }],
        },
        'health',
      ),
    ).toThrow(/transition\(\) on progress, which changes continuously/);
  });
});

describe("whether a pack needs the play's history", () => {
  it('is known from what it reads', () => {
    const plain = packWith({ root: [{ type: 'text', text: '{combo}' }] }, 'combo');
    expect(compilePack(plain).needsPlay).toBe(false);
    expect(compilePack(packWith(POP, 'combo')).needsPlay).toBe(true);
    expect(
      compilePack(packWith({ root: [{ type: 'text', text: '{since(miss)}' }] }, 'combo')).needsPlay,
    ).toBe(true);
    expect(
      compilePack(packWith({ root: [{ type: 'text', text: "{failed ? 'x' : 'y'}" }] }, 'combo'))
        .needsPlay,
    ).toBe(true);
  });
});
