import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, classicThemeWithAccent } from '@ord/core';
import type { HitWindows, StylePackManifest, Value, WidgetFrame, WidgetSources } from '@ord/core';
import { paramValues, themeValues } from '../src/render/hud/pack/pack-params.ts';
import { readPackValues } from '../src/render/hud/pack/pack-values.ts';
import type { HudState } from '../src/render/types.ts';

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };

const STATE = {
  score: 123_456,
  combo: 12,
  maxCombo: 30,
  accuracy: 0.9876,
  client: 'lazer',
  health: 0.6,
  showSkip: true,
  countdown: { remainingSeconds: 3, progress: 0.5, alpha: 1 },
  songProgress: { progress: 0.25, intro: false },
  keys: {
    labels: ['K1', 'K2'],
    down: [true, false],
    counts: [4, 2],
    pressed: [true, true],
    other: { down: [false, false], counts: [0, 0], pressed: [false, false] },
  },
  keyHistory: {
    clockRate: 1,
    presses: [
      [
        { down: 100, up: 200, count: 1 },
        { down: 20_000, up: 20_100, count: 2 },
      ],
      [{ down: 25_000, up: Number.POSITIVE_INFINITY, count: 1 }],
    ],
  },
  hitError: {
    unstableRate: 88.5,
    average: -3,
    marks: [
      { offset: 5, result: 300, fade: 0.1 },
      { offset: -20, result: 100, fade: 0.6 },
    ],
  },
  judgements: { count300: 10, count100: 2, count50: 1, countMiss: 3 },
} as unknown as HudState;

function read(names: string[], state: Partial<HudState> = {}, time = 30_000): Map<string, Value> {
  const into = new Map<string, Value>();
  readPackValues(into, names, { ...STATE, ...state } as HudState, WINDOWS, time, null);
  return into;
}

describe('the values a style pack reads of a frame', () => {
  it('reads the HUD state, and only the names asked for', () => {
    const values = read(['hp', 'combo', 'combo.max', 'score', 'accuracy.text', 'client']);
    expect([...values]).toEqual([
      ['hp', 0.6],
      ['combo', 12],
      ['combo.max', 30],
      ['score', 123_456],
      ['accuracy.text', '98.76'],
      ['client', 'lazer'],
    ]);
  });

  it('gives the hit error marks oldest first, the windows, the judgements and the keys', () => {
    const values = read([
      'hitError.marks',
      'hitError.ur',
      'hitError.average',
      'windows.hit50',
      'count.great',
      'count.miss',
      'k1.pressed',
      'k2.count',
      'k1.label',
    ]);
    expect(values.get('hitError.marks')).toEqual([
      { offset: -20, result: 100, fade: 0.6 },
      { offset: 5, result: 300, fade: 0.1 },
    ]);
    expect(values.get('hitError.ur')).toBe(88.5);
    expect(values.get('hitError.average')).toBe(-3);
    expect(values.get('windows.hit50')).toBe(120);
    expect(values.get('count.great')).toBe(10);
    expect(values.get('count.miss')).toBe(3);
    expect(values.get('k1.pressed')).toBe(true);
    expect(values.get('k2.count')).toBe(2);
    expect(values.get('k1.label')).toBe('K1');
  });

  it('lists the presses of the last ten seconds in real ms, the open one ending now', () => {
    const presses = read(['keys.presses'], {}, 30_000).get('keys.presses') as unknown as {
      key: number;
      start: number;
      end: number;
    }[];
    expect(presses).toEqual([
      { key: 1, start: 20_000, end: 20_100 },
      { key: 2, start: 25_000, end: 30_000 },
    ]);
    // At half the speed ten real seconds are 5000 beatmap ms: the press at 20 s is out of reach.
    const slow = read(
      ['keys.presses'],
      { keyHistory: { ...STATE.keyHistory!, clockRate: 0.5 } },
      30_000,
    );
    expect((slow.get('keys.presses') as unknown as unknown[]).length).toBe(1);
  });

  it('reads the widgets when they are loaded, and no value when they are not', () => {
    const names = [
      'pp',
      'stars',
      'bpm',
      'grade',
      'progress',
      'leaderboard.liveRank',
      'beatmap.maxCombo',
    ];
    const without = read(names);
    expect(without.get('pp')).toBeNull();
    expect(without.get('stars')).toBeNull();
    expect(without.get('grade')).toBeNull();
    expect(without.get('progress')).toBe(0.25);
    const widgets = {
      pp: { current: 120.5, fc: 130, ss: 140 },
      stars: 6.5,
      bpm: 180,
      grade: 'XH',
      progress: { fraction: 0.5, elapsedMs: 10, totalMs: 20, intro: false },
      leaderboard: { rows: [], liveRank: 7 },
    } as unknown as WidgetFrame;
    const sources = { clockRate: 1, difficulty: { maxCombo: 500 } } as unknown as WidgetSources;
    const withWidgets = read(names, { widgets, widgetSources: sources });
    expect(withWidgets.get('pp')).toBe(120.5);
    expect(withWidgets.get('stars')).toBe(6.5);
    expect(withWidgets.get('bpm')).toBe(180);
    expect(withWidgets.get('grade')).toBe('SS');
    expect(withWidgets.get('progress')).toBe(0.5);
    expect(withWidgets.get('leaderboard.liveRank')).toBe(7);
    expect(withWidgets.get('beatmap.maxCombo')).toBe(500);
  });

  it('gives the neutral value for what the application does not compute yet', () => {
    const values = read([
      'inBreak',
      'kiai',
      'beat.phase',
      'beat.index',
      'beat.length',
      'beat.inMeasure',
      'count.sliderBreak',
      'beatmap.cs',
      'player.avatar',
    ]);
    expect(values.get('inBreak')).toBe(false);
    expect(values.get('kiai')).toBe(false);
    expect(values.get('count.sliderBreak')).toBe(0);
    for (const name of [
      'beat.phase',
      'beat.index',
      'beat.length',
      'beat.inMeasure',
      'beatmap.cs',
      'player.avatar',
    ]) {
      expect(values.get(name)).toBeNull();
    }
  });

  it('is empty after each read, and leaves out a name that is not in the catalogue', () => {
    const into = new Map<string, Value>([['old', 1]]);
    readPackValues(into, ['hp', 'constructor', '__proto__'], STATE, WINDOWS, 0, null);
    expect([...into.keys()]).toEqual(['hp']);
  });
});

describe('the parameters and the theme of a pack', () => {
  const manifest = {
    params: [
      { key: 'size', kind: 'number', label: 'S', default: 40, min: 1, max: 99, step: 1 },
      { key: 'tone', kind: 'colour', label: 'T', default: 'accent' },
      { key: 'fixed', kind: 'colour', label: 'F', default: '#102030' },
      { key: 'on', kind: 'boolean', label: 'O', default: true },
      { key: 'shape', kind: 'enum', label: 'E', default: 'circle', choices: [] },
      {
        key: 'face',
        kind: 'image',
        label: 'I',
        default: 'frame',
        choices: ['frame'],
        library: true,
      },
      { key: 'type', kind: 'font', label: 'Y', default: 'body' },
    ],
    assets: { frame: { file: 'images/frame.png' } },
  } as unknown as StylePackManifest;

  it('turns options into values, with theme roles resolved and a picture by where it is from', () => {
    const values = paramValues(
      manifest,
      { size: 55, tone: 'muted', face: 'a'.repeat(64), on: false },
      CLASSIC_THEME,
    );
    expect(values.get('size')).toBe(55);
    expect(values.get('on')).toBe(false);
    expect(values.get('shape')).toBe('circle');
    expect(values.get('type')).toBe('body');
    expect(values.get('tone')).toMatchObject({ kind: 'colour', r: 0xa9, g: 0xb1, b: 0xc2 });
    expect(values.get('fixed')).toMatchObject({ r: 0x10, g: 0x20, b: 0x30 });
    expect(values.get('face')).toEqual({ kind: 'image', source: 'library', id: 'a'.repeat(64) });
    expect(paramValues(manifest, {}, CLASSIC_THEME).get('face')).toEqual({
      kind: 'image',
      source: 'pack',
      id: 'frame',
    });
    expect(paramValues(manifest, { face: '' }, CLASSIC_THEME).get('face')).toBeNull();
  });

  it('follows the theme: another theme gives other colours, the font roles stand for themselves', () => {
    const classic = themeValues(CLASSIC_THEME);
    const director = themeValues(classicThemeWithAccent('#ff0000'));
    expect(classic.get('theme.accent')).not.toEqual(director.get('theme.accent'));
    expect(classic.get('theme.body')).toBe('body');
    expect(classic.get('theme.surface')).toMatchObject({ a: CLASSIC_THEME.colours.surfaceAlpha });
    expect([...classic.keys()]).toHaveLength(12);
  });
});
