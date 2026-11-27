/**
 * What the preview does about the loudness of the mix, step by step (`LoudnessTracker`): the steps
 * are called in the order and interleavings the mix's async work can make of them, with nothing
 * decoded, planned or timed, so that each interleaving is a plain sequence of calls.
 */
import { describe, expect, it } from 'vitest';
import { normalizationGain } from '../src/export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import { LoudnessCache } from '../src/studio/preview/loudness-cache.ts';
import type { LoudnessMemory } from '../src/studio/preview/loudness-memory.ts';
import type { LoudnessReading } from '../src/studio/preview/loudness-status.ts';
import { ESTIMATE_MARGIN_DB, LoudnessTracker } from '../src/studio/preview/loudness-tracker.ts';

const M20: LoudnessMeasurement = { integratedLufs: -20, samplePeak: 0.1 };
const M30: LoudnessMeasurement = { integratedLufs: -30, samplePeak: 0.1 };
const gainFor = (measure: LoudnessMeasurement, target: number): number =>
  normalizationGain(measure, target);

/** A project the tracker is asked to measure: a new time line each time stands for an edit. */
function project(offline: string[] = []) {
  return { timeline: {}, layout: {}, offline: new Set(offline) };
}

function setUp(
  options: {
    target?: number | null;
    provisional?: LoudnessMeasurement | null;
    /** The last real measure of this session, kept by an earlier tracker of the project. */
    applied?: LoudnessMeasurement | null;
    /** The project as it is now, when the test says whether it has sounds of media files. */
    now?: () => {
      timeline: unknown;
      layout: unknown;
      offline: ReadonlySet<string>;
      media: boolean;
    };
  } = {},
) {
  const gains: number[] = [];
  const told: { mix: number | null; measured: boolean }[] = [];
  const normalizings: boolean[] = [];
  const readings: LoudnessReading[] = [];
  let cancelled = 0;
  const kept: { key: string; measure: LoudnessMeasurement }[] = [];
  const cache = new LoudnessCache();
  const memory: LoudnessMemory = {
    cache,
    provisional: options.provisional ?? null,
    applied: options.applied ?? null,
    keep: (key, measure) => kept.push({ key, measure }),
  };
  const state = { target: options.target === undefined ? -14 : options.target };
  const tracker = new LoudnessTracker(
    {
      setGain: (gain, normalizing, mix, measured) => {
        gains.push(gain);
        told.push({ mix, measured });
        normalizings.push(normalizing);
      },
      cancelMeasure: () => void cancelled++,
      show: (reading) => readings.push(reading),
    },
    memory,
    () => state.target,
    options.now,
  );
  return {
    tracker,
    gains,
    told,
    normalizings,
    readings,
    kept,
    cache,
    state,
    cancelled: () => cancelled,
    last: () => readings.at(-1),
  };
}

/** Claims a project, gets its key, hands its plan over: the measure is under way as `id`. */
function measure(t: ReturnType<typeof setUp>, key: string, id: number, edit = project()) {
  const claim = t.tracker.claim(edit)!;
  expect(t.tracker.keyed(claim, key)).toBe('send');
  expect(t.tracker.wanted(key)).toBe(true);
  t.tracker.sent(key, id);
  return claim;
}

describe('a measure of the whole mix', () => {
  it('shows Measuring… from the claim, and the result with the gain of the target when it answers', () => {
    const t = setUp();
    measure(t, 'K', 1);
    expect(t.last()).toEqual({ state: 'measuring', progress: null });
    t.tracker.answer(M20, 1);
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -14));
    expect(t.kept).toEqual([{ key: 'K', measure: M20 }]);
  });

  it('says how far it is, to the percent, only while it is under way', () => {
    const t = setUp();
    t.tracker.progress(0.3);
    expect(t.readings).toEqual([]);
    measure(t, 'K', 1);
    t.tracker.progress(0.4);
    t.tracker.progress(0.404);
    t.tracker.progress(0.5);
    expect(t.readings.filter((r) => r.state === 'measuring' && r.progress !== null)).toEqual([
      { state: 'measuring', progress: 0.4 },
      { state: 'measuring', progress: 0.5 },
    ]);
  });

  it('reads Failed when the worker could not make it', () => {
    const t = setUp();
    measure(t, 'K', 1);
    t.tracker.answer(null, 1);
    expect(t.last()).toEqual({ state: 'failed' });
  });

  it('reads Failed when the work for the claim failed, and measures the same project again the next time', () => {
    const t = setUp();
    const edit = project();
    const claim = t.tracker.claim(edit)!;
    t.tracker.failed(claim);
    expect(t.last()).toEqual({ state: 'failed' });
    expect(t.tracker.claim(edit)).not.toBeNull();
  });
});

describe('a project that is claimed again', () => {
  it('is nothing the second time, while it is the same project', () => {
    const t = setUp();
    const edit = project();
    expect(t.tracker.claim(edit)).not.toBeNull();
    expect(t.tracker.claim(edit)).toBeNull();
    // The files the library lacks are part of it.
    expect(t.tracker.claim({ ...edit, offline: new Set(['a']) })).not.toBeNull();
  });

  it('lets the measure under way go on when an edit leaves the sound alone, whichever of the two claims sends it', () => {
    const t = setUp();
    const first = t.tracker.claim(project())!;
    expect(t.tracker.keyed(first, 'K')).toBe('send');
    // The edit comes while the first one gets its plan ready.
    const second = t.tracker.claim(project())!;
    expect(t.tracker.keyed(second, 'K')).toBe('going');
    // The first finds its mix still wanted, and sends it: the measure is not lost.
    expect(t.tracker.wanted('K')).toBe(true);
    t.tracker.sent('K', 1);
    expect(t.tracker.keyed(t.tracker.claim(project())!, 'K')).toBe('going');
    t.tracker.answer(M20, 1);
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('does not let the plan of an edit that was undone replace the measure of the mix that came back', () => {
    const t = setUp();
    measure(t, 'K0', 1);
    // An edit changes the sound: K1 is being got ready when it is undone, and K0 is the mix again.
    const edit = t.tracker.claim(project())!;
    expect(t.tracker.keyed(edit, 'K1')).toBe('send');
    const undo = t.tracker.claim(project())!;
    expect(t.tracker.keyed(undo, 'K0')).toBe('going');
    // K1 is no longer wanted: its plan is not sent, so K0's measure is not replaced in the worker.
    expect(t.tracker.wanted('K1')).toBe(false);
    t.tracker.answer(M20, 1);
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
    expect(t.kept).toEqual([{ key: 'K0', measure: M20 }]);
  });

  it('lets go of the mix a claim was getting ready when its work fails after another claim took over', () => {
    const t = setUp();
    const first = t.tracker.claim(project())!;
    expect(t.tracker.keyed(first, 'K')).toBe('send');
    const second = t.tracker.claim(project())!;
    expect(t.tracker.keyed(second, 'K')).toBe('going');
    // The first one's files could not be decoded: nobody will send K.
    t.tracker.failed(first);
    expect(t.tracker.wanted('K')).toBe(false);
    expect(t.last()).toEqual({ state: 'failed' });
    // And the project is measured again by the next claim, not stuck.
    expect(t.tracker.claim(project())).not.toBeNull();
  });

  it('can be measured again at once by Analyze now, though a measure that was never sent was waited for', () => {
    const t = setUp();
    const first = t.tracker.claim(project())!;
    expect(t.tracker.keyed(first, 'K')).toBe('send');
    t.tracker.sent('K', 1);
    t.tracker.answer(M20, 1);
    t.tracker.analyze();
    const again = t.tracker.claim(project())!;
    // The cache has the mix, but the user asked for a new measure.
    expect(t.tracker.keyed(again, 'K')).toBe('send');
  });

  it('takes a measure of another mix in the place of the one under way, which goes on until the plan is sent', () => {
    const t = setUp();
    measure(t, 'K0', 1);
    const claim = t.tracker.claim(project())!;
    expect(t.tracker.keyed(claim, 'K1')).toBe('send');
    expect(t.cancelled()).toBe(0);
    // A claim that came after it gets its way; the older one is no longer wanted.
    const newer = t.tracker.claim(project())!;
    expect(t.tracker.isLatest(claim)).toBe(false);
    expect(t.tracker.keyed(claim, 'K1')).toBeNull();
    expect(t.tracker.keyed(newer, 'K2')).toBe('send');
    expect(t.tracker.wanted('K1')).toBe(false);
    expect(t.tracker.wanted('K2')).toBe(true);
  });
});

describe('an answer', () => {
  it('is kept under the key of the request it answers, not under the key of the mix that came meanwhile', () => {
    const t = setUp();
    measure(t, 'K0', 1);
    // The sound changes: the mix K1 is being got ready when the answer for K0 comes.
    const claim = t.tracker.claim(project())!;
    expect(t.tracker.keyed(claim, 'K1')).toBe('send');
    t.tracker.answer(M30, 1);
    // K0 is cached, for the day it is the mix again; nothing is kept for the project file, and the
    // mix as it is now has no measure yet.
    expect(t.cache.get('K0')).toEqual(M30);
    expect(t.cache.get('K1')).toBeUndefined();
    expect(t.kept).toEqual([]);
    expect(t.last()).toEqual({ state: 'measuring', progress: null });
    // Then the plan of K1 goes to the worker, and its answer is the one that counts.
    t.tracker.sent('K1', 2);
    t.tracker.answer(M20, 2);
    expect(t.kept).toEqual([{ key: 'K1', measure: M20 }]);
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('is dropped when it is not of the request the worker was last given (an older one, or one never sent)', () => {
    const t = setUp();
    measure(t, 'K', 5);
    t.tracker.answer(M30, 4);
    expect(t.cache.count).toBe(0);
    expect(t.last()).toEqual({ state: 'measuring', progress: null });
    t.tracker.answer(M20, 5);
    expect(t.cache.get('K')).toEqual(M20);
    // And one that comes twice counts once.
    t.tracker.answer(M30, 5);
    expect(t.cache.get('K')).toEqual(M20);
  });

  it('is nothing once the tracker is let go', () => {
    const t = setUp();
    measure(t, 'K', 1);
    t.tracker.dispose();
    t.tracker.answer(M20, 1);
    expect(t.cache.count).toBe(0);
    expect(t.kept).toEqual([]);
  });
});

describe('the measures kept', () => {
  it('serve a mix that was measured before, whether by going back to it or by switching normalisation off and on', () => {
    const t = setUp();
    measure(t, 'A', 1);
    t.tracker.answer(M20, 1);
    measure(t, 'B', 2);
    t.tracker.answer(M30, 2);
    expect(t.tracker.gain).toBeCloseTo(gainFor(M30, -14));
    // Back to the first mix: its measure, with nothing measured.
    const claim = t.tracker.claim(project())!;
    expect(t.tracker.keyed(claim, 'A')).toBe('known');
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -14));
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
    // The project file keeps the measure of the mix it is now.
    expect(t.kept.at(-1)).toEqual({ key: 'A', measure: M20 });
  });

  it('are the last eight, and no more', () => {
    const t = setUp();
    for (let i = 0; i < 9; i++) {
      measure(t, `K${i}`, i + 1);
      t.tracker.answer(M20, i + 1);
    }
    expect(t.tracker.keyed(t.tracker.claim(project())!, 'K0')).toBe('send');
    expect(t.tracker.keyed(t.tracker.claim(project())!, 'K1')).toBe('known');
  });

  it('are used for the project file’s measure at once, until the mix’s own is known', () => {
    const t = setUp({ provisional: M20 });
    t.tracker.targetChanged();
    // With nothing else to go by, the file's measure is what the sound is brought to the target with.
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -14));
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('of a tracker made anew start from the last real measure of the session, never from the older file’s', () => {
    // The file says -25.3 LUFS (+11.3 dB); the real measure of this session, -4.1 (-9.9 dB), was
    // applied before the playback was rebuilt for an edit.
    const file: LoudnessMeasurement = { integratedLufs: -25.3, samplePeak: 0.05 };
    const real: LoudnessMeasurement = { integratedLufs: -4.1, samplePeak: 0.5 };
    const t = setUp({ provisional: file, applied: real });
    t.tracker.targetChanged();
    expect(t.tracker.gain).toBeCloseTo(gainFor(real, -14));
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -4.1 });
    // The re-measure of the edited mix is in flight: the gain stays, the reading stays.
    measure(t, 'K2', 1, project(['edit']));
    expect(t.tracker.gain).toBeCloseTo(gainFor(real, -14));
    expect(Math.max(...t.gains)).toBeLessThan(gainFor(file, -14));
    expect(t.readings.every((r) => r.state !== 'measured' || r.lufs === -4.1)).toBe(true);
  });

  it('are the lower of the file’s gain and the guess’s, once there is a guess, until the mix’s own is known', () => {
    const guess: LoudnessMeasurement = { integratedLufs: -12, samplePeak: 0.1 };
    const t = setUp({ provisional: M20 });
    t.tracker.estimate(guess);
    const fromGuess = gainFor(guess, -14) * 10 ** (-ESTIMATE_MARGIN_DB / 20);
    expect(t.tracker.gain).toBe(Math.min(gainFor(M20, -14), fromGuess));
    // A guess that is higher than the file's does not raise it.
    const quiet: LoudnessMeasurement = { integratedLufs: -40, samplePeak: 0.1 };
    const u = setUp({ provisional: M20 });
    u.tracker.estimate(quiet);
    expect(u.tracker.gain).toBe(gainFor(M20, -14));
  });

  it('are the whole gain once the key of the mix says the file’s measure is of it', () => {
    const t = setUp({ provisional: M20 });
    t.cache.set('K', M20);
    expect(t.tracker.keyed(t.tracker.claim(project())!, 'K')).toBe('known');
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -14));
  });

  it('of a file measured for another mix do not make the sound louder than the mix’s own measure gives, until it is known', () => {
    // The file says -25 LUFS (+11 dB); the mix as it is measures -4 LUFS (-10 dB).
    const stale: LoudnessMeasurement = { integratedLufs: -25, samplePeak: 0.05 };
    const real: LoudnessMeasurement = { integratedLufs: -4, samplePeak: 0.5 };
    const t = setUp({ provisional: stale });
    const guess: LoudnessMeasurement = { integratedLufs: -16, samplePeak: 0.1 };
    t.tracker.estimate(guess);
    measure(t, 'K', 1);
    const before = t.tracker.gain;
    // The guess, trusted less, is below the file's +11 dB: that is the gain until the answer.
    expect(before).toBe(gainFor(guess, -14) * 10 ** (-ESTIMATE_MARGIN_DB / 20));
    expect(before).toBeLessThan(gainFor(stale, -14));
    t.tracker.answer(real, 1);
    expect(t.tracker.gain).toBeCloseTo(gainFor(real, -14));
    expect(t.tracker.gain).toBeLessThan(before);
  });
});

describe('the gain', () => {
  it('follows a new target at once from the measure, with nothing measured', () => {
    const t = setUp();
    measure(t, 'K', 1);
    t.tracker.answer(M20, 1);
    t.state.target = -23;
    t.tracker.targetChanged();
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -23));
    expect(t.last()).toMatchObject({ state: 'measured', lufs: -20 });
    expect(t.cancelled()).toBe(0);
  });

  it('is brought to the target from the song’s guess until the mix is measured, and corrected then', () => {
    const t = setUp();
    measure(t, 'K', 1);
    t.tracker.estimate({ integratedLufs: -18, samplePeak: 0.1 });
    // The guess is of the song alone, so the sound starts below the gain it gives, never above.
    const guessed = gainFor({ integratedLufs: -18, samplePeak: 0.1 }, -14);
    expect(t.tracker.gain).toBeCloseTo(guessed * 10 ** (-ESTIMATE_MARGIN_DB / 20));
    expect(t.tracker.gain).toBeLessThan(guessed);
    expect(t.last()).toEqual({ state: 'measuring', progress: null });
    t.tracker.answer(M30, 1);
    expect(t.tracker.gain).toBeCloseTo(gainFor(M30, -14));
  });

  it('plays below what the finished measure gives while it is under way, when the mix is louder than the guess took it to be', () => {
    const t = setUp();
    measure(t, 'K', 1);
    // The song alone is -24 LUFS; with the hit sounds and effects the mix measures 9.6 dB louder.
    t.tracker.estimate({ integratedLufs: -24, samplePeak: 0.1 });
    const finished = gainFor({ integratedLufs: -24 + 9.6, samplePeak: 0.1 }, -14);
    expect(t.tracker.gain).toBeLessThan(finished);
    t.tracker.answer({ integratedLufs: -24 + 9.6, samplePeak: 0.1 }, 1);
    expect(t.tracker.gain).toBeCloseTo(finished);
  });

  it('keeps the gain of the measure it has while an edited mix is measured, and does not use the guess then', () => {
    const t = setUp();
    measure(t, 'K', 1);
    t.tracker.answer(M20, 1);
    t.tracker.estimate({ integratedLufs: -40, samplePeak: 0.1 });
    const before = t.tracker.gain;
    measure(t, 'K2', 2, project(['a']));
    expect(t.tracker.gain).toBe(before);
    t.tracker.answer(M30, 2);
    expect(t.tracker.gain).toBeCloseTo(gainFor(M30, -14));
  });

  it('is not known while the mix is normalised and nothing says what it sounds like, and is once something does', () => {
    const t = setUp();
    expect(t.tracker.gainKnown).toBe(false);
    measure(t, 'K', 1);
    expect(t.tracker.gainKnown).toBe(false);
    t.tracker.estimate({ integratedLufs: -18, samplePeak: 0.1 });
    expect(t.tracker.gainKnown).toBe(true);
    const measured = setUp();
    measure(measured, 'K', 1);
    measured.tracker.answer(M20, 1);
    expect(measured.tracker.gainKnown).toBe(true);
    expect(setUp({ provisional: M20 }).tracker.gainKnown).toBe(true);
  });

  it('is known when the mix is not normalised, and when the loudness could not be found (nothing to wait for)', () => {
    const off = setUp({ target: null });
    expect(off.tracker.gainKnown).toBe(true);
    const failed = setUp();
    measure(failed, 'K', 1);
    expect(failed.tracker.gainKnown).toBe(false);
    failed.tracker.answer(null, 1);
    expect(failed.tracker.gainKnown).toBe(true);
    // A new project is waited for again.
    failed.tracker.claim(project());
    expect(failed.tracker.gainKnown).toBe(false);
    const broken = setUp();
    broken.tracker.failed(broken.tracker.claim(project())!);
    expect(broken.tracker.gainKnown).toBe(true);
    // Switched on from off, with nothing to take it from, it is waited for.
    off.state.target = -14;
    expect(off.tracker.gainKnown).toBe(false);
  });

  it('is waited for until the mix is measured as it is when it has sounds of media files, whatever the guess or the file says', () => {
    let edit = project();
    let media = true;
    const t = setUp({ provisional: M20, now: () => ({ ...edit, media }) });
    // Nothing is claimed yet: the file's measure is of the mix as it was.
    expect(t.tracker.gainKnown).toBe(false);
    const claim = t.tracker.claim(edit)!;
    t.tracker.estimate({ integratedLufs: -18, samplePeak: 0.1 });
    expect(t.tracker.gainKnown).toBe(false);
    expect(t.tracker.keyed(claim, 'K')).toBe('send');
    t.tracker.sent('K', 1);
    expect(t.tracker.gainKnown).toBe(false);
    t.tracker.answer(M30, 1);
    expect(t.tracker.gainKnown).toBe(true);
    // Any new time line is another project to the gate until its claim is keyed (the cache then
    // answers at once for a mix measured before); the claim has the same rule.
    edit = { ...edit, timeline: {} };
    expect(t.tracker.gainKnown).toBe(false);
    const again = t.tracker.claim(edit)!;
    expect(t.tracker.keyed(again, 'K2')).toBe('send');
    expect(t.tracker.gainKnown).toBe(false);
    t.tracker.sent('K2', 2);
    t.tracker.answer(M20, 2);
    expect(t.tracker.gainKnown).toBe(true);
    // Back to a mix measured before: known at once from the cache.
    edit = { ...edit, timeline: {} };
    t.cache.set('K3', M30);
    expect(t.tracker.keyed(t.tracker.claim(edit)!, 'K3')).toBe('known');
    expect(t.tracker.gainKnown).toBe(true);
    // Without sounds of media files the guess and the file stand for the mix again.
    edit = { ...edit, timeline: {} };
    media = false;
    expect(t.tracker.gainKnown).toBe(true);
  });

  it('is known for good once the mix worker is lost, whatever project comes after', () => {
    const t = setUp({ now: () => ({ ...project(), media: true }) });
    expect(t.tracker.gainKnown).toBe(false);
    t.tracker.claim(project());
    t.tracker.workerLost();
    expect(t.tracker.gainKnown).toBe(true);
    expect(t.last()).toEqual({ state: 'failed' });
    // A project claimed later is not waited for either: there is nobody to measure it.
    t.tracker.claim(project());
    expect(t.tracker.gainKnown).toBe(true);
  });

  it('is never taken from the guess once a measure of this session is known', () => {
    const t = setUp({ provisional: M30, applied: M20 });
    t.tracker.estimate({ integratedLufs: -5, samplePeak: 0.1 });
    t.tracker.targetChanged();
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -14));
  });

  it('tells the sound whether the mix is normalised, even when the gain is 1 either way', () => {
    const t = setUp({ provisional: { integratedLufs: -14, samplePeak: 0.1 } });
    t.tracker.targetChanged();
    expect(t.tracker.gain).toBe(1);
    t.state.target = null;
    t.tracker.targetChanged();
    expect(t.normalizings.at(-1)).toBe(false);
    t.state.target = -14;
    t.tracker.targetChanged();
    expect(t.normalizings.at(-1)).toBe(true);
  });

  it('is 1 and says nothing while the mix is not normalised, and comes back with the target', () => {
    const t = setUp();
    measure(t, 'K', 1);
    t.tracker.answer(M20, 1);
    t.state.target = null;
    t.tracker.stop();
    expect(t.tracker.gain).toBe(1);
    expect(t.last()).toEqual({ state: 'none' });
    t.state.target = -14;
    t.tracker.targetChanged();
    expect(t.tracker.gain).toBeCloseTo(gainFor(M20, -14));
  });

  it('gives up a measure under way when the normalisation is switched off, and measures again when it is on', () => {
    const t = setUp();
    const edit = project();
    const claim = t.tracker.claim(edit)!;
    expect(t.tracker.keyed(claim, 'K')).toBe('send');
    t.tracker.sent('K', 1);
    t.state.target = null;
    t.tracker.stop();
    expect(t.cancelled()).toBe(1);
    t.state.target = -14;
    expect(t.tracker.claim(edit)).not.toBeNull();
    // What the worker made before it heard is of no use to the project that was given up.
    t.tracker.answer(M20, 1);
    expect(t.cache.count).toBe(0);
  });
});

describe('the gain told for the sound of a project', () => {
  it('is measured for the project of the claim it was measured for, and a guess for the next one', () => {
    const t = setUp();
    measure(t, 'K0', 1);
    t.tracker.answer(M20, 1);
    expect(t.told.at(-1)).toEqual({ mix: 1, measured: true });
    // The next edit: its sound has the measure of the one before as its guess.
    const next = t.tracker.claim(project())!;
    expect(t.told.at(-1)).toEqual({ mix: 2, measured: false });
    // The gain is told again for the new project though it is the same number.
    expect(t.gains.at(-1)).toBeCloseTo(gainFor(M20, -14));
    expect(t.tracker.keyed(next, 'K1')).toBe('send');
    expect(t.told.at(-1)).toEqual({ mix: 2, measured: false });
    t.tracker.sent('K1', 2);
    t.tracker.answer(M20, 2);
    expect(t.told.at(-1)).toEqual({ mix: 2, measured: true });
  });

  it('is not measured for a claim when the answer that comes is of the mix before it', () => {
    const t = setUp();
    measure(t, 'K0', 1);
    // Claimed, its key not worked out yet: the measure under way answers.
    const next = t.tracker.claim(project())!;
    t.tracker.answer(M20, 1);
    expect(t.told.filter((entry) => entry.mix === 2 && entry.measured)).toEqual([]);
    expect(t.tracker.keyed(next, 'K1')).toBe('send');
    expect(t.told.filter((entry) => entry.mix === 2 && entry.measured)).toEqual([]);
  });

  it('is measured for a project whose measure the cache has', () => {
    const t = setUp();
    t.cache.set('K', M20);
    const claim = t.tracker.claim(project())!;
    expect(t.tracker.keyed(claim, 'K')).toBe('known');
    expect(t.told.at(-1)).toEqual({ mix: 1, measured: true });
  });

  it('is for all sound while the normalisation is off', () => {
    const t = setUp({ target: null });
    t.tracker.targetChanged();
    expect(t.told.at(-1)).toEqual({ mix: null, measured: true });
  });

  it('is still for the project numbered last when its claim was dropped, never for all sound', () => {
    const t = setUp();
    measure(t, 'K0', 1);
    t.tracker.answer(M30, 1);
    expect(t.gains.at(-1)).toBeGreaterThan(5);
    // The next edit's measure fails: nothing is claimed, and the target is moved.
    t.tracker.failed(t.tracker.claim(project())!);
    t.state.target = -23;
    t.tracker.targetChanged();
    expect(t.told.at(-1)).toEqual({ mix: 2, measured: false });
    // The same after "Analyze now".
    t.tracker.analyze();
    t.state.target = -16;
    t.tracker.targetChanged();
    expect(t.told.at(-1)).toEqual({ mix: 2, measured: false });
  });

  it('numbers a project once, whoever asks first', () => {
    const t = setUp();
    const edit = project();
    const mix = t.tracker.mixOf(edit);
    expect(t.tracker.mixOf(edit)).toBe(mix);
    expect(t.tracker.claim(edit)!.mix).toBe(mix);
    expect(t.tracker.mixOf(project())).toBe(mix + 1);
  });
});
