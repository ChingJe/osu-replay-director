import { describe, expect, it } from 'vitest';
import { masterGain } from '@ord/core/edit';
import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';
import { LoudnessStatus, measuredReading } from '../src/studio/preview/loudness-status.ts';
import {
  MeterState,
  STEM_SCALE,
  TRACK_SCALE,
  PEAK_HOLD_MS,
  analyzeEnabled,
  loudnessHint,
  dbToPlace,
  faderKeyStep,
  formatDb,
  loudnessText,
  meterFraction,
  nudgeOf,
  parseDb,
  placeToDb,
  scopeText,
  spread,
  stemChange,
  stemTargets,
} from '../src/studio/mixer/mixer-model.ts';

describe('the fader law', () => {
  it('puts 0 dB at 78 % of the way up and the ends at the ends', () => {
    expect(dbToPlace(0)).toBeCloseTo(0.78);
    expect(dbToPlace(TRACK_SCALE.min)).toBe(0);
    expect(dbToPlace(TRACK_SCALE.max)).toBe(1);
    // Beyond the range it is held at the ends.
    expect(dbToPlace(-90)).toBe(0);
    expect(dbToPlace(30)).toBe(1);
  });

  it('is its own inverse over the range and rises with the place', () => {
    let last = -Infinity;
    for (let place = 0.02; place <= 1; place += 0.02) {
      const db = placeToDb(place);
      expect(db).toBeGreaterThan(last);
      last = db;
      expect(dbToPlace(db)).toBeCloseTo(place, 6);
    }
  });

  it('reads the lowest places as -inf', () => {
    expect(placeToDb(0)).toBe(TRACK_SCALE.min);
    expect(placeToDb(0.005)).toBe(TRACK_SCALE.min);
    expect(placeToDb(1)).toBe(TRACK_SCALE.max);
  });
});

describe('the number box', () => {
  it('shows tenths, a sign above 0 and -inf at the bottom', () => {
    expect(formatDb(0)).toBe('0.0');
    expect(formatDb(2.5)).toBe('+2.5');
    expect(formatDb(-3)).toBe('-3.0');
    expect(formatDb(-60)).toBe('-inf');
  });

  it('reads what is typed, within the range, and nothing that is no level', () => {
    expect(parseDb('-6')).toBe(-6);
    expect(parseDb(' +3.5 dB ')).toBe(3.5);
    expect(parseDb('-inf')).toBe(-60);
    expect(parseDb('∞')).toBe(null);
    expect(parseDb('-∞')).toBe(-60);
    expect(parseDb('99')).toBe(12);
    expect(parseDb('-100')).toBe(-60);
    expect(parseDb('')).toBe(null);
    expect(parseDb('loud')).toBe(null);
  });
});

describe('spread', () => {
  it('is not mixed for equal values and gives the range for different ones', () => {
    expect(spread([-3, -3])).toEqual({ value: -3, min: -3, max: -3, mixed: false });
    const mixed = spread([-6, 0, 3]);
    expect(mixed.mixed).toBe(true);
    expect([mixed.min, mixed.max]).toEqual([-6, 3]);
    expect(mixed.value).toBeCloseTo(-1);
    expect(spread([])).toEqual({ value: 0, min: 0, max: 0, mixed: false });
  });
});

function timeline(): EditTimeline {
  const clip = (id: string): GameplayAudioClip =>
    ({
      id,
      kind: 'gameplayAudio',
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
    }) as unknown as GameplayAudioClip;
  return {
    audio: [
      { id: 'a1', clips: [clip('p1'), clip('p2'), clip('p3')] },
      { id: 'a2', clips: [{ id: 'm1', kind: 'media' }] },
    ],
  } as unknown as EditTimeline;
}

describe('what the stem faders act on', () => {
  it('is the selected game sound clips of the track, else all of them', () => {
    const none = stemTargets(timeline(), [], 'a1');
    expect(none.mode).toBe('all');
    expect(none.list.map((clip) => clip.id)).toEqual(['p1', 'p2', 'p3']);
    const some = stemTargets(timeline(), ['p2', 'p3', 'm1', 'elsewhere'], 'a1');
    expect(some.mode).toBe('selected');
    expect(some.list.map((clip) => clip.id)).toEqual(['p2', 'p3']);
    // A selection on another track does not count.
    expect(stemTargets(timeline(), ['m1'], 'a1').mode).toBe('all');
    expect(stemTargets(timeline(), [], 'a2').list).toEqual([]);
    // A track that is not there has none.
    expect(stemTargets(timeline(), ['p1'], 'a9').list).toEqual([]);
  });

  it('says which clips in the line under the faders', () => {
    expect(scopeText(stemTargets(timeline(), [], 'a1'), 'A1')).toBe('all 3 clips on A1');
    expect(scopeText(stemTargets(timeline(), ['p2'], 'a1'), 'A1')).toBe(
      '1 selected clip (of 3 on A1)',
    );
    expect(scopeText(stemTargets(timeline(), ['p1', 'p2', 'p3'], 'a1'), 'A1')).toBe(
      '3 selected clips',
    );
  });
});

describe('the meter', () => {
  it('maps -60 to +6 dBFS onto its height', () => {
    expect(meterFraction(0)).toBe(0);
    expect(meterFraction(10 ** (-60 / 20))).toBeCloseTo(0);
    expect(meterFraction(1)).toBeCloseTo(60 / 66);
    expect(meterFraction(10)).toBe(1);
  });

  it('rises at once, falls slowly and holds its highest peak for a moment', () => {
    const meter = new MeterState();
    meter.update(1000, 1);
    const top = meter.bar;
    expect(top).toBeCloseTo(60 / 66);
    meter.update(1100, 0.01);
    expect(meter.bar).toBeLessThan(top);
    expect(meter.bar).toBeGreaterThan(meterFraction(0.01));
    expect(meter.hold).toBeCloseTo(top);
    // Still held before the hold time is over, falling after it.
    meter.update(1000 + PEAK_HOLD_MS - 100, 0.01);
    expect(meter.hold).toBeCloseTo(top);
    meter.update(1000 + PEAK_HOLD_MS + 500, 0.01);
    expect(meter.hold).toBeLessThan(top);
    meter.reset();
    expect([meter.bar, meter.hold]).toEqual([0, 0]);
  });
});

describe('the master gain the meters divide by (the schedule’s own rule)', () => {
  it('is what the schedule multiplies by: 1 while normalising, except at the bottom', () => {
    expect(masterGain({ volumeDb: -6, normalize: true, targetLufs: -14 })).toBe(1);
    expect(masterGain({ volumeDb: -60, normalize: true, targetLufs: -14 })).toBe(0);
    expect(masterGain({ volumeDb: 0, normalize: false, targetLufs: -14 })).toBe(1);
    expect(masterGain({ volumeDb: -6, normalize: false, targetLufs: -14 })).toBeCloseTo(0.501, 3);
    expect(masterGain({ volumeDb: -60, normalize: false, targetLufs: -14 })).toBe(0);
  });
});

describe('the stem faders’ scale', () => {
  it('reaches +24 dB, where a clip’s stem can be, and keeps the track scale at +12', () => {
    expect(STEM_SCALE.max).toBe(24);
    expect(dbToPlace(24, STEM_SCALE)).toBe(1);
    expect(dbToPlace(18, STEM_SCALE)).toBeLessThan(1);
    // A level above +12 is not squeezed to +12 as on the track scale.
    expect(placeToDb(dbToPlace(18, STEM_SCALE), STEM_SCALE)).toBeCloseTo(18, 6);
    expect(placeToDb(1, TRACK_SCALE)).toBe(12);
    expect(parseDb('20', STEM_SCALE)).toBe(20);
    expect(parseDb('20', TRACK_SCALE)).toBe(12);
  });

  it('keeps a +18 stem through a wheel tick instead of setting it to +12', () => {
    const tick = nudgeOf(spread([18, 18]), 0.5, STEM_SCALE);
    expect(tick).toEqual({ db: 18.5, alt: false });
    expect(nudgeOf(spread([18]), -0.5, STEM_SCALE).db).toBe(17.5);
    // The ends of the scale hold.
    expect(nudgeOf(spread([24]), 0.5, STEM_SCALE).db).toBe(24);
    expect(nudgeOf(spread([-60]), -0.5, STEM_SCALE).db).toBe(-60);
  });

  it('moves values that differ all by the step, so that their differences stay', () => {
    const mixed = spread([-3, 18]);
    const tick = nudgeOf(mixed, 0.5, STEM_SCALE);
    expect(tick.alt).toBe(true);
    // The edit is an offset of 0.5 for every clip: no clip is set to the mean.
    expect(stemChange(tick.db, { alt: tick.alt, base: mixed.value })).toEqual({
      mode: 'offset',
      value: 0.5,
    });
  });

  it('turns an Alt drag into an offset from where it began, and a plain drag into a level', () => {
    // Pressed at the mean +9 of two clips and dragged to +12: both go up 3 dB.
    expect(stemChange(12, { alt: true, base: 9 })).toEqual({ mode: 'offset', value: 3 });
    expect(stemChange(12, { alt: false, base: 9 })).toEqual({ mode: 'set', value: 12 });
  });

  it('reaches a base above +12 without a jump on the first move', () => {
    // The base above +12 is reachable on this scale, so the first move does not jump.
    const base = spread([12, 24]).value;
    expect(placeToDb(dbToPlace(base, STEM_SCALE), STEM_SCALE)).toBeCloseTo(base, 6);
  });
});

describe('the keys of a focused fader', () => {
  it('are the up and down arrows, half a dB each, and nothing else', () => {
    expect(faderKeyStep('ArrowUp')).toBe(0.5);
    expect(faderKeyStep('ArrowDown')).toBe(-0.5);
    for (const key of ['ArrowLeft', 'ArrowRight', ' ', 'Delete', 'k']) {
      expect(faderKeyStep(key)).toBeNull();
    }
  });
});

const MEASURED_20 = {
  state: 'measured',
  lufs: -20,
  gainDb: 6,
  reachedLufs: -14,
  limited: false,
} as const;

describe('the loudness line', () => {
  it('says what is known of the loudness of the whole mix', () => {
    expect(loudnessText({ state: 'measuring', progress: null })).toBe('Measuring…');
    expect(loudnessText({ state: 'measuring', progress: 0.432 })).toBe('Measuring… 43 %');
    expect(loudnessText({ state: 'measuring', progress: 1 })).toBe('Measuring… 99 %');
    expect(loudnessText({ state: 'none' })).toBe('Measured when you export');
    expect(loudnessText({ state: 'failed' })).toMatch(/could not be measured/i);
    // The gain is the one the export applies: the target minus the loudness.
    const measure = (lufs: number) => ({ integratedLufs: lufs, samplePeak: 0.1 });
    expect(loudnessText(measuredReading(measure(-17.3), -14))).toBe(
      'Measured -17.3 LUFS · +3.3 dB',
    );
    expect(loudnessText(measuredReading(measure(-9.04), -14))).toBe('Measured -9.0 LUFS · -5.0 dB');
    expect(loudnessText(measuredReading(measure(-14), -14))).toBe('Measured -14.0 LUFS · 0.0 dB');
    expect(loudnessText(measuredReading(measure(Number.NEGATIVE_INFINITY), -14))).toBe(
      'Measured silence · 0.0 dB',
    );
    expect(loudnessText(measuredReading(measure(-13.96), -14))).toBe(
      'Measured -14.0 LUFS · 0.0 dB',
    );
  });

  it('adds the level reached when the peak ceiling holds the gain back', () => {
    // A 0.776 peak leaves 1.2 dB up to -1 dBFS, so -17.3 LUFS can only get to -16.1.
    const held = measuredReading({ integratedLufs: -17.3, samplePeak: 0.776 }, -14);
    expect(held).toMatchObject({ limited: true });
    expect(loudnessText(held)).toBe('Measured -17.3 LUFS · +1.2 dB → -16.1 LUFS (peak-limited)');
    // Within a tenth of the target it is not called limited.
    const near = measuredReading({ integratedLufs: -14.04, samplePeak: 0.8 }, -14);
    expect(loudnessText(near)).toBe('Measured -14.0 LUFS · 0.0 dB');
  });

  it('works the gain out from the target at once, and keeps the peak under the ceiling', () => {
    const measure = { integratedLufs: -20, samplePeak: 0.4 };
    const at = (target: number) => measuredReading(measure, target);
    expect(at(-14)).toEqual({
      state: 'measured',
      lufs: -20,
      gainDb: expect.closeTo(6, 6),
      reachedLufs: expect.closeTo(-14, 6),
      limited: false,
    });
    expect(at(-23)).toEqual({
      state: 'measured',
      lufs: -20,
      gainDb: expect.closeTo(-3, 3),
      reachedLufs: expect.closeTo(-23, 6),
      limited: false,
    });
    // 12 dB up would put the 0.4 peak over -1 dBFS: the gain stops at the ceiling.
    const loud = at(-8) as { gainDb: number };
    expect(loud.gainDb).toBeCloseTo(20 * Math.log10(10 ** (-1 / 20) / 0.4), 6);
  });

  it('tells the listeners only of a change', () => {
    const status = new LoudnessStatus();
    const calls: string[] = [];
    const stop = status.subscribe(() => calls.push(status.reading.state));
    status.set({ state: 'measuring', progress: null });
    status.set({ state: 'measuring', progress: null });
    status.set({ state: 'measuring', progress: 0.5 });
    status.set({ ...MEASURED_20, gainDb: 6 });
    status.set({ ...MEASURED_20, gainDb: 6 });
    status.set({ ...MEASURED_20, lufs: -19, gainDb: 5 });
    stop();
    status.set({ state: 'none' });
    expect(calls).toEqual(['measuring', 'measuring', 'measured', 'measured']);
  });
});

describe('Analyze now', () => {
  it('can be pressed unless the mix is not normalised, is being measured or has no preview to measure it', () => {
    expect(analyzeEnabled(true, { state: 'none' })).toBe(true);
    expect(analyzeEnabled(true, { ...MEASURED_20, gainDb: 6 })).toBe(true);
    // A measure that failed can be tried again.
    expect(analyzeEnabled(true, { state: 'failed' })).toBe(true);
    expect(analyzeEnabled(true, { state: 'measuring', progress: null })).toBe(false);
    expect(analyzeEnabled(true, { state: 'unavailable' })).toBe(false);
    expect(analyzeEnabled(false, { state: 'none' })).toBe(false);
    expect(loudnessText({ state: 'unavailable' })).toMatch(/no sound output/i);
  });
});

describe('the loudness hint', () => {
  it('says the measure is of the whole video, and that an In to Out export is measured on its own', () => {
    expect(loudnessHint(true)).toMatch(/whole video/);
    expect(loudnessHint(true)).toMatch(/In to Out export is measured on its own/);
    expect(loudnessHint(false)).toBe('Off: the video keeps the level you mixed.');
  });
});
