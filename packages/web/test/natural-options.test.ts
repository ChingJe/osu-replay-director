import { describe, expect, it } from 'vitest';
import {
  NATURAL_PRESETS,
  NATURAL_PRESET_IDS,
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_PLAYERS,
  NATURAL_TUNING_RANGES,
  framesFromInputs,
  generateAutoInputs,
  normalizeAutoCursor,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import { autoFrames } from '../src/playback/auto-frames.ts';
import { packFrames, unpackFrames } from '../src/playback/frame-pack.ts';
import {
  ADVANCED_GROUPS,
  MAIN_OPTIONS,
  NATURAL_PRESET_INFO,
  presetListName,
  presetName,
} from '../src/play/natural-options.ts';
import { makeMap } from './play-helpers.ts';

const ALL = [...MAIN_OPTIONS, ...ADVANCED_GROUPS.flatMap((group) => group.options)];

describe("the natural cursor's options", () => {
  it('name every preset', () => {
    expect(NATURAL_PRESET_INFO.map((info) => info.id)).toEqual(NATURAL_PRESET_IDS);
    expect(presetName('players')).toBe('Like players');
    expect(presetListName('conservative')).toBe('Conservative (default)');
    expect(presetListName('players')).toBe('Like players');
  });

  it('have unique ids, marks on their sliders and the defaults where the tuning has them', () => {
    expect(new Set(ALL.map((option) => option.id)).size).toBe(ALL.length);
    for (const option of ALL) {
      expect(option.position(NATURAL_TUNING_DEFAULTS), option.id).toBeCloseTo(
        option.defaultPosition,
        9,
      );
      for (const mark of option.players ?? []) {
        expect(mark, option.id).toBeGreaterThanOrEqual(0);
        expect(mark, option.id).toBeLessThanOrEqual(1);
      }
      expect(option.players !== null || option.playersNote !== undefined, option.id).toBe(true);
    }
  });

  it('cover both ends of every range, and stay within it', () => {
    for (const option of ALL) {
      for (const position of [0, 1]) {
        const tuning = option.withPosition(NATURAL_TUNING_DEFAULTS, position);
        expect(normalizeAutoCursor({ tuning }).tuning, option.id).toEqual(tuning);
        expect(option.position(tuning), option.id).toBeCloseTo(position, 2);
      }
      // Past the ends: clamped.
      const beyond = option.withPosition(NATURAL_TUNING_DEFAULTS, 2);
      expect(beyond, option.id).toEqual(option.withPosition(NATURAL_TUNING_DEFAULTS, 1));
    }
    const ends = (position: number) =>
      ALL.reduce(
        (tuning, option) => option.withPosition(tuning, position),
        NATURAL_TUNING_DEFAULTS,
      );
    for (const [key, range] of Object.entries(NATURAL_TUNING_RANGES)) {
      const low = ends(0)[key as keyof typeof NATURAL_TUNING_DEFAULTS];
      const high = ends(1)[key as keyof typeof NATURAL_TUNING_DEFAULTS];
      expect(low, key).toEqual(
        key === 'kindBias' ? [range[0], range[0], range[0], range[0]] : range[0],
      );
      expect(high, key).toEqual(
        key === 'kindBias' ? [range[1], range[1], range[1], range[1]] : range[1],
      );
    }
  });

  it('set one field each (the anticipation two), to a thousandth', () => {
    const changed = (id: string, position: number) => {
      const option = ALL.find((each) => each.id === id)!;
      const tuning = option.withPosition(NATURAL_TUNING_DEFAULTS, position);
      return Object.keys(tuning).filter(
        (key) =>
          JSON.stringify(tuning[key as keyof typeof tuning]) !==
          JSON.stringify(NATURAL_TUNING_DEFAULTS[key as keyof typeof tuning]),
      );
    };
    expect(changed('anticipation', 0.5)).toEqual(['progressCap', 'nearAway']);
    expect(changed('jumpArc', 0.5)).toEqual(['jumpArc']);
    expect(changed('kind-restless', 0.9)).toEqual(['kindBias']);
    const waits = ALL.find((option) => option.id === 'waitActivity')!;
    expect(waits.withPosition(NATURAL_TUNING_DEFAULTS, 0.123456).waitActivity).toBe(
      Math.round(0.25 * 16 ** 0.123456 * 1000) / 1000,
    );
    // A factor's slider is as far from ×1 one way as the other.
    expect(waits.position(NATURAL_TUNING_DEFAULTS)).toBeCloseTo(0.5, 9);
  });

  it('read the value as shown', () => {
    const show = (id: string, tuning = NATURAL_TUNING_DEFAULTS) =>
      ALL.find((option) => option.id === id)!.format(tuning);
    expect(show('anticipation')).toBe('cap 60%, away 0.0 R');
    expect(show('anticipation', NATURAL_PRESETS.players)).toBe('cap 90%, away 2.0 R');
    expect(show('jumpArc')).toBe('none');
    expect(show('followSlack')).toBe('×1.00 (0.85 R)');
    expect(show('leanTime')).toBe('40 ms');
  });

  it('show players where the measured table puts them, the same on every slider of a field', () => {
    const at = (id: string) => ALL.find((option) => option.id === id)!;
    // The cap's own slider: its median at 0.53 of a range from 0.3 to 0.95.
    const [lo, hi] = NATURAL_TUNING_RANGES.progressCap;
    expect(at('progressCap').players![1]).toBeCloseTo(
      (NATURAL_TUNING_PLAYERS.progressCap[1] - lo) / (hi - lo),
      9,
    );
    expect(at('followSlack').players).toEqual(at('followSlack-advanced').players);
    // The anticipation setting tells both of its measures in the same numbers.
    const note = at('anticipation').playersNote!;
    for (const value of NATURAL_TUNING_PLAYERS.progressCap) {
      expect(note).toContain(`${Math.round(value * 100)}%`);
    }
    expect(note).toContain('2.3 R');
    expect(at('kind-restless').playersNote).toBe(
      'Players: 30% of waits (70% of waits of 2.5 s or more)',
    );
    // Notes come on top of the ends, never in their place.
    expect(at('kind-stay').ends).toEqual(['Rarer', 'More often']);
  });
});

describe("Auto's frames between threads", () => {
  const map = makeMap(
    Array.from(
      { length: 16 },
      (_, k) => `${80 + k * 20},${100 + (k % 3) * 60},${1000 + k * 300},1,0`,
    ),
  );

  it('pack and unpack to the same frames', () => {
    const frames = framesFromInputs(generateAutoInputs(map, { cursor: { style: 'natural' } }));
    const packed = packFrames(frames);
    expect(packed.data.length).toBe(4 * frames.length);
    expect(unpackFrames(packed)).toEqual(frames);
    expect(unpackFrames(packFrames([]))).toEqual([]);
  });

  it('come out the same from a copy of the parsed beatmap (as the worker gets it)', () => {
    const text = [
      'osu file format v14',
      '[Difficulty]',
      'CircleSize:4',
      'OverallDifficulty:8',
      'ApproachRate:9',
      'SliderMultiplier:1.4',
      '[TimingPoints]',
      '0,500,4,2,0,100,1,0',
      '[HitObjects]',
      '100,100,1000,1,0',
      '300,200,1500,2,0,L|400:200,2,100',
      '200,300,3000,1,0',
    ].join('\n');
    const parsed = parseBeatmap(text, 'stable');
    const choice = {
      style: 'natural',
      keys: 'single',
      seed: 9,
      tuning: NATURAL_PRESETS.players,
    } as const;
    expect(autoFrames(processBeatmap(structuredClone(parsed), { mods: [] }), choice)).toEqual(
      autoFrames(processBeatmap(parsed, { mods: [] }), choice),
    );
  });
});
