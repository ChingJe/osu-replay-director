/**
 * The loudness reading of `PreviewMix`: the mix is measured once however often it is mixed, the
 * gain follows the measures, and play can start once the gain is known (also without the video
 * playing).
 */
import { describe, expect, it, vi } from 'vitest';
import { normalizationGain } from '../src/export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../src/export/audio/loudness.ts';
import { ESTIMATE_MARGIN_DB } from '../src/studio/preview/loudness-tracker.ts';
import { LoudnessCache } from '../src/studio/preview/loudness-cache.ts';
import type { MixProject } from '../src/studio/preview/preview-mix.ts';
import type { LoudnessMemory } from '../src/studio/preview/loudness-memory.ts';
import { newTimeline } from './project-fixtures.ts';
import { bytes, decoding } from './preview-mix-mocks.ts';
import {
  MEASURE,
  decoded,
  deferred,
  flush,
  measureOnce,
  pcm,
  reset,
  setUp,
  untilMicrotasks,
} from './preview-mix-support.ts';

vi.mock(
  '../src/export/audio/mix-key.ts',
  async () => (await import('./preview-mix-mocks.ts')).mixKeyModule,
);
vi.mock(
  '../src/export/export-audio.ts',
  async () => (await import('./preview-mix-mocks.ts')).exportAudioModule,
);
vi.mock(
  '../src/export/audio/audio-plan.ts',
  async () => (await import('./preview-mix-mocks.ts')).audioPlanModule,
);
vi.mock(
  '../src/export/audio/media-sources.ts',
  async () => (await import('./preview-mix-mocks.ts')).mediaSourcesModule,
);

describe('when the loudness is measured', () => {
  it('measures a project once however often it is mixed, and again when what it sounds like changed', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: -14 });
    const first = mix.begin(0, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(measured).toHaveLength(1);
    // The same time line and layout in a project made anew (as the page makes it each time).
    current.project = { ...project, offline: new Set(), solo: new Set(['track']) };
    await mix.begin(500, 'seek', null);
    await mix.begin(900, 'splice', null);
    await flush();
    expect(measured).toHaveLength(1);
    // Another time line that sounds different.
    decoding.tag = 'b';
    current.project = { ...project, timeline: newTimeline() };
    await mix.begin(900, 'splice', null);
    await flush();
    expect(measured).toHaveLength(2);
  });

  it('does not measure again for an edit that leaves what the mix sounds like alone', async () => {
    reset();
    const { mix, measured, current, project, heard } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    expect(measured).toHaveLength(1);
    // A picture moved: another time line, the same sound.
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('measures again when a file the mix plays from changed under the same URL', async () => {
    reset();
    bytes.files.set('song', 'music');
    bytes.files.set('hit', 'click');
    // What is measured is kept across the preview hosts of a project, as the project file keeps it.
    const memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      applied: null,
      keep: () => {},
    };
    const first = setUp({ normalize: -14, memory });
    await measureOnce(first.mix, MEASURE, first.heard);
    expect(first.measured).toHaveLength(1);
    // The project is opened again with the files as they were: the same plan, the same sound.
    const same = setUp({ normalize: -14, memory });
    await measureOnce(same.mix);
    expect(same.measured).toEqual([]);
    // The file under 'hit' changed: the plan is the same, the sound is not.
    bytes.files.set('hit', 'a louder click');
    const changed = setUp({ normalize: -14, memory });
    await measureOnce(changed.mix);
    expect(changed.measured).toHaveLength(1);
  });

  it('keeps saying what it measured while an edit of the picture is looked at, not Measuring…', async () => {
    reset();
    const { mix, current, project, heard, status } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    const seen: string[] = [];
    status.subscribe(() => seen.push(status.reading.state));
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await flush();
    expect(seen).not.toContain('measuring');
    expect(status.reading.state).toBe('measured');
  });

  it('does not measure a sound again when the mix goes back to it (undo), and keeps the gain of each', async () => {
    reset();
    const { mix, measured, current, project, heard, gains } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    decoding.tag = 'b';
    current.project = { ...project, timeline: newTimeline() };
    await measureOnce(mix, { integratedLufs: -26, samplePeak: 0.1 }, heard);
    expect(measured).toHaveLength(2);
    expect(gains.at(-1)).toBeCloseTo(
      normalizationGain({ integratedLufs: -26, samplePeak: 0.1 }, -14),
    );
    // Back to the first sound: its measure is still kept.
    decoding.tag = 'a';
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(2);
    expect(gains.at(-1)).toBeCloseTo(normalizationGain(MEASURE, -14));
  });

  it('holds eight sounds, so that a ninth makes the first be measured again', async () => {
    reset();
    const { mix, measured, current, project, heard } = setUp({ normalize: -14 });
    for (const tag of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']) {
      decoding.tag = tag;
      current.project = { ...project, timeline: newTimeline() };
      await measureOnce(mix, MEASURE, heard);
    }
    expect(measured).toHaveLength(9);
    decoding.tag = 'b';
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(9);
    decoding.tag = 'a';
    current.project = { ...project, timeline: newTimeline() };
    await measureOnce(mix);
    expect(measured).toHaveLength(10);
  });

  it('lets the measure under way go on when an edit leaves what the mix sounds like alone', async () => {
    reset();
    const { mix, measured, current, project, status, heard } = setUp({ normalize: -14 });
    await measureOnce(mix);
    expect(measured).toHaveLength(1);
    heard.progress(0.5);
    // A picture moved while the mix is being measured: another time line, the same sound.
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring', progress: 0.5 });
    heard.report(MEASURE);
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('sends the measure once when an edit that leaves the sound alone comes while its files are decoded', async () => {
    reset();
    const { mix, measured, current, project, heard, status } = setUp({ normalize: -14 });
    // The whole mix has a sample no mixing has handed over: its measure waits for it to be decoded.
    decoding.plans.whole = ['hit', 'late'];
    const first = mix.refreshLoudness();
    await untilMicrotasks(() => decoding.waiting.has('late'));
    // An edit of the picture: another time line, the same sound; its refresh finds the same key.
    current.project = { ...project, timeline: newTimeline() };
    const second = mix.refreshLoudness();
    await flush();
    await decoded('song', 'hit', 'late');
    await Promise.all([first, second]);
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    heard.report(MEASURE);
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
    // "Analyze now" is not held up by a measure that was never sent.
    await mix.analyze();
    await flush();
    expect(measured).toHaveLength(2);
  });

  it('keeps the answer for the mix it measured, not for the one that came while it was under way', async () => {
    reset();
    const kept: { key: string; measure: LoudnessMeasurement }[] = [];
    const memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      applied: null,
      keep: (key, measure) => kept.push({ key, measure }),
    };
    const { mix, measured, current, project, heard, status, gains } = setUp({
      normalize: -14,
      memory,
    });
    await measureOnce(mix);
    expect(measured).toHaveLength(1);
    const firstAsked = heard.asked.id;
    // The sound changes (another sample too, which has to be decoded before its measure is sent).
    decoding.tag = 'b';
    decoding.plans.whole = ['hit', 'late'];
    current.project = { ...project, timeline: newTimeline() };
    const second = mix.refreshLoudness();
    await untilMicrotasks(() => decoding.waiting.has('late'));
    // The answer for the first mix arrives now.
    heard.report({ integratedLufs: -30, samplePeak: 0.1 }, firstAsked);
    expect(kept).toEqual([]);
    expect(gains.at(-1)).not.toBeCloseTo(10 ** (16 / 20));
    await decoded('late');
    await second;
    await flush();
    expect(measured).toHaveLength(2);
    // The answer for the second is the one that is kept, under the key of the second mix.
    heard.report(MEASURE);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.measure).toEqual(MEASURE);
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
    // Going back to the first mix finds its own measure in the cache, not the other's.
    decoding.tag = 'a';
    decoding.plans.whole = ['hit'];
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await flush();
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -30 });
  });

  it('works the gain out again at once for a new target, without a measure', async () => {
    reset();
    const { mix, measured, current, project, heard, gains, status } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    expect(gains.at(-1)).toBeCloseTo(10 ** (6 / 20));
    current.project = { ...project, normalize: -23 };
    mix.targetChanged();
    expect(gains.at(-1)).toBeCloseTo(10 ** (-3 / 20));
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -20 });
    expect(measured).toHaveLength(1);
    // The slow path after the project rests has nothing more to do.
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
  });

  describe('which sound a gain is for', () => {
    const edit = (current: { project: MixProject }, project: MixProject): MixProject => {
      current.project = { ...project, timeline: newTimeline() };
      decoding.tag = decoding.tag === 'a' ? 'b' : 'a';
      return current.project;
    };

    it('names each project by a number: the same for the same time line, another for an edit', async () => {
      reset();
      const { mix, begun, current, project } = setUp({ normalize: -14 });
      const first = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await first;
      await mix.begin(500, 'seek', null);
      edit(current, project);
      await mix.begin(900, 'splice', null);
      expect(begun.map((start) => start.mix)).toEqual([1, 1, 2]);
    });

    it('tells a gain not measured for a project as such, whatever was measured for the project before it', async () => {
      reset();
      const { mix, begun, current, project, heard, told } = setUp({ normalize: -14 });
      await measureOnce(mix, MEASURE, heard);
      expect(told.at(-1)).toMatchObject({ mix: 1, measured: true });
      const big = told.at(-1)!.gain;
      // An edit: the project the measure was of is no longer the one being mixed.
      edit(current, project);
      await mix.begin(500, 'splice', null);
      await flush();
      const since = told.filter((entry) => entry.mix === 2);
      expect(since.length).toBeGreaterThan(0);
      for (const entry of since) expect(entry.measured).toBe(false);
      expect(begun.at(-1)!.mix).toBe(2);
      // Its own measure, when it comes, is told as measured for it.
      heard.report({ integratedLufs: -20, samplePeak: 0.5 });
      await flush();
      expect(told.at(-1)).toMatchObject({ mix: 2, measured: true });
      expect(told.at(-1)!.gain).not.toBeCloseTo(big);
    });

    it('does not tell the answer of the measure before as measured for a project claimed after it', async () => {
      reset();
      const { mix, current, project, heard, told } = setUp({ normalize: -14 });
      const first = mix.begin(0, 'seek', null);
      await decoded('song', 'hit');
      await first;
      await flush();
      // The measure of project 1 is still going on when the edit is mixed (its key is not worked out yet).
      edit(current, project);
      await mix.begin(500, 'splice', null);
      heard.report({ integratedLufs: -30, samplePeak: 0.1 });
      await flush();
      expect(told.filter((entry) => entry.mix === 2 && entry.measured)).toEqual([]);
      expect(told.filter((entry) => entry.mix === 1 && entry.measured).length).toBeLessThanOrEqual(
        1,
      );
    });

    it('names the project a measure for the rest of the time line is of, ahead of its mixing', async () => {
      reset();
      const { mix, begun, current, project, heard, told } = setUp({ normalize: -14 });
      await measureOnce(mix, MEASURE, heard);
      edit(current, project);
      await mix.refreshLoudness();
      await flush();
      expect(told.filter((entry) => entry.mix === 2).every((entry) => !entry.measured)).toBe(true);
      heard.report({ integratedLufs: -25, samplePeak: 0.2 });
      await flush();
      expect(told.at(-1)).toMatchObject({ mix: 2, measured: true });
      // The mixing that follows is of the same project, so the same number.
      await mix.begin(700, 'splice', null);
      expect(begun.at(-1)!.mix).toBe(2);
    });
  });

  it('needs no measure to switch the normalisation off and on again', async () => {
    reset();
    const { mix, measured, current, project, heard, gains, status } = setUp({ normalize: -14 });
    await measureOnce(mix, MEASURE, heard);
    current.project = { ...project, normalize: null };
    await mix.refreshLoudness();
    expect(gains.at(-1)).toBe(1);
    expect(status.reading).toEqual({ state: 'none' });
    current.project = { ...project, normalize: -14 };
    mix.targetChanged();
    expect(gains.at(-1)).toBeCloseTo(10 ** (6 / 20));
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('brings the sound to the target from the song’s guess until the whole mix is measured', async () => {
    reset();
    const { mix, current, project, heard, gains, status } = setUp({ normalize: -14 });
    const refreshed = mix.refreshLoudness();
    // The mix is being measured once it asks for its files.
    await untilMicrotasks(() => decoding.waiting.size > 0);
    // The worker has the song and tells what it sounds like on its own.
    heard.estimate({ integratedLufs: -18, samplePeak: 0.1 });
    // Below the gain the song gives, by the margin the guess is not trusted beyond.
    expect(gains.at(-1)).toBeCloseTo(10 ** ((4 - ESTIMATE_MARGIN_DB) / 20));
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    await decoded('song', 'hit');
    await refreshed;
    await flush();
    // The whole mix is quieter: the gain is corrected when it is known.
    heard.report({ integratedLufs: -22, samplePeak: 0.1 });
    expect(gains.at(-1)).toBeCloseTo(10 ** (8 / 20));
    expect(status.reading).toMatchObject({ state: 'measured', lufs: -22 });
    void current;
    void project;
  });

  it('tells how far the measure is, to the percent', async () => {
    reset();
    const { mix, status, heard } = setUp({ normalize: -14 });
    await measureOnce(mix);
    heard.progress(0.4);
    expect(status.reading).toEqual({ state: 'measuring', progress: 0.4 });
    const seen: unknown[] = [];
    status.subscribe(() => seen.push(status.reading));
    heard.progress(0.404);
    expect(seen).toEqual([]);
    heard.progress(0.5);
    expect(status.reading).toEqual({ state: 'measuring', progress: 0.5 });
  });

  it('keeps each measure for the project file, and does not measure a mix the file holds a measure of', async () => {
    reset();
    const kept: { key: string; measure: LoudnessMeasurement }[] = [];
    const memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      applied: null,
      keep: (key, measure) => kept.push({ key, measure }),
    };
    const first = setUp({ normalize: -14, memory });
    await measureOnce(first.mix, MEASURE, first.heard);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.measure).toEqual(MEASURE);
    expect(typeof kept[0]!.key).toBe('string');
    // The project is opened again: its file's measure is in a new cache, and applies at once.
    reset();
    const reopened = setUp({
      normalize: -14,
      memory: {
        cache: Object.assign(new LoudnessCache(), {}),
        provisional: MEASURE,
        applied: null,
        keep: () => {},
      },
    });
    reopened.mix.targetChanged();
    // With no guess yet, the file's measure is what there is to go by.
    expect(reopened.gains.at(-1)).toBeCloseTo(10 ** (6 / 20));
    // The cache holds it by the key, so that the mix as it is needs no measure.
    const again = new LoudnessCache();
    again.set(kept[0]!.key, MEASURE);
    const third = setUp({
      normalize: -14,
      memory: { cache: again, provisional: MEASURE, applied: null, keep: () => {} },
    });
    await measureOnce(third.mix);
    expect(third.measured).toEqual([]);
    expect(third.status.reading).toMatchObject({ state: 'measured', lufs: -20 });
  });

  it('measures the project again after a measure that failed', async () => {
    reset();
    const { mix, measured } = setUp({ normalize: -14 });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    decoding.failWhole = true;
    const first = mix.begin(100, 'seek', null);
    await decoded('song', 'hit');
    await first;
    await flush();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(measured).toHaveLength(0);
    decoding.failWhole = false;
    await mix.begin(200, 'seek', null);
    await flush();
    expect(measured).toHaveLength(1);
    errors.mockRestore();
  });
});

/** The project of `setUp` with a clip of a media file on its first audio track (`muted`, `disabled`: how it is). */
function withMediaClip(
  current: { project: MixProject },
  how: { muted?: boolean; disabled?: boolean } = {},
): void {
  const { timeline } = current.project;
  const [first, ...rest] = timeline.audio;
  const clip = { id: 'media-1', kind: 'media', disabled: how.disabled === true } as never;
  current.project = {
    ...current.project,
    timeline: {
      ...timeline,
      audio: [{ ...first!, muted: how.muted === true, clips: [clip] }, ...rest],
    },
  };
}

describe('when play can start: the gain is known', () => {
  const GUESS: LoudnessMeasurement = { integratedLufs: -18, samplePeak: 0.1 };

  it('is when the song’s guess is there, for a mix of the song and the play’s sounds', async () => {
    reset();
    const { mix, heard } = setUp({ normalize: -14 });
    expect(mix.gainKnown).toBe(false);
    const refreshed = mix.refreshLoudness();
    await untilMicrotasks(() => decoding.waiting.size > 0);
    expect(mix.gainKnown).toBe(false);
    heard.estimate(GUESS);
    expect(mix.gainKnown).toBe(true);
    await decoded('song', 'hit');
    await refreshed;
  });

  it('is when the mix is not normalised', () => {
    reset();
    expect(setUp({ normalize: null }).mix.gainKnown).toBe(true);
  });

  it('is when the mix worker fails, and stays so for the next project', async () => {
    reset();
    const { mix, heard, current, project } = setUp({ normalize: -14 });
    expect(mix.gainKnown).toBe(false);
    heard.fail(new Error('the worker died'));
    expect(mix.gainKnown).toBe(true);
    current.project = { ...project, timeline: newTimeline() };
    expect(mix.gainKnown).toBe(true);
  });

  it('is only once the mix is measured as it is, when a media file sounds in it: not for the guess', async () => {
    reset();
    const { mix, heard, current } = setUp({ normalize: -14 });
    withMediaClip(current);
    const refreshed = mix.refreshLoudness();
    await untilMicrotasks(() => decoding.waiting.size > 0);
    heard.estimate(GUESS);
    expect(mix.gainKnown).toBe(false);
    await decoded('song', 'hit');
    await refreshed;
    await flush();
    expect(mix.gainKnown).toBe(false);
    heard.report({ integratedLufs: -22, samplePeak: 0.1 });
    expect(mix.gainKnown).toBe(true);
    // An edit is another project until its claim is keyed: nothing is known for it yet.
    current.project = { ...current.project, timeline: { ...current.project.timeline } };
    expect(mix.gainKnown).toBe(false);
  });

  it('does not count a media clip that is not heard: on a muted track, or switched off', async () => {
    for (const how of [{ muted: true }, { disabled: true }]) {
      reset();
      const { mix, heard, current } = setUp({ normalize: -14 });
      withMediaClip(current, how);
      const refreshed = mix.refreshLoudness();
      await untilMicrotasks(() => decoding.waiting.size > 0);
      heard.estimate(GUESS);
      expect(mix.gainKnown).toBe(true);
      await decoded('song', 'hit');
      await refreshed;
    }
  });
});

describe('the loudness reading', () => {
  it('measures without a mixing, shows Measuring until the worker answers, then the result', async () => {
    reset();
    const { mix, measured, status, heard } = setUp({ normalize: -14 });
    expect(status.reading).toEqual({ state: 'none' });
    const refreshed = mix.refreshLoudness();
    await decoded('song', 'hit');
    await refreshed;
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    heard.report({ integratedLufs: -17.3, samplePeak: 0.1 });
    const reading = status.reading;
    expect(reading.state).toBe('measured');
    if (reading.state === 'measured') {
      expect(reading.lufs).toBe(-17.3);
      expect(reading.gainDb).toBeCloseTo(3.3, 10);
    }
  });

  it('measures the same project again on request, and reads Measuring until the answer', async () => {
    reset();
    const { mix, measured, status, heard } = setUp({ normalize: -14 });
    const first = mix.refreshLoudness();
    await decoded('song', 'hit');
    await first;
    await flush();
    heard.report({ integratedLufs: -20, samplePeak: 0.1 });
    // The project did not change: nothing is measured again unless it is asked for.
    await mix.refreshLoudness();
    await flush();
    expect(measured).toHaveLength(1);
    expect(status.reading.state).toBe('measured');
    await mix.analyze();
    await flush();
    expect(measured).toHaveLength(2);
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
  });

  it('shows nothing, and measures nothing, while the mix is not normalised', async () => {
    reset();
    const { mix, measured, status, gains } = setUp({ normalize: null });
    await mix.refreshLoudness();
    await flush();
    expect(status.reading).toEqual({ state: 'none' });
    expect(measured).toEqual([]);
    expect(gains.at(-1) ?? 1).toBe(1);
  });

  it('reads a measure the worker could not make as a failure', async () => {
    reset();
    const { mix, status, heard } = setUp({ normalize: -14 });
    await measureOnce(mix);
    heard.report(null);
    expect(status.reading).toEqual({ state: 'failed' });
  });

  it('reads Failed when the whole mix cannot be planned', async () => {
    reset();
    const { mix, status } = setUp({ normalize: -14 });
    decoding.failWhole = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(mix.refreshLoudness()).rejects.toThrow('no plan');
    expect(status.reading).toEqual({ state: 'failed' });
    vi.restoreAllMocks();
  });

  it('does not decode the sound files of the clips while the mix is not normalised', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: null });
    await mix.refreshLoudness();
    // An edit (another time line) and a request to measure again.
    current.project = { ...project, timeline: newTimeline() };
    await mix.refreshLoudness();
    await mix.analyze();
    expect(decoding.mediaCalls).toBe(0);
    expect(decoding.asked).toEqual([]);
    // Nothing is measured, and the worker has nothing to give up.
    expect(measured).toEqual([]);
  });

  it('measures the newer project when an older refresh is still decoding the clips’ sounds', async () => {
    reset();
    const { mix, measured, current, project } = setUp({ normalize: -14 });
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const older = mix.refreshLoudness();
    await flush();
    // An edit: another time line, whose refresh is quick and finishes first.
    const newer = { ...project, timeline: newTimeline() };
    current.project = newer;
    const newerRefresh = mix.refreshLoudness();
    await decoded('song', 'hit');
    await newerRefresh;
    await flush();
    expect(measured).toHaveLength(1);
    // The older one is done decoding now: it has nothing to say any more.
    slow.resolve();
    await older;
    await flush();
    expect(measured).toHaveLength(1);
  });

  it('leaves the reading alone once the mix is given up, whatever it still has under way', async () => {
    reset();
    const { mix, status, heard, measured } = setUp({ normalize: -14 });
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refresh = mix.refreshLoudness();
    await flush();
    expect(status.reading).toEqual({ state: 'measuring', progress: null });
    // The host is replaced: the new one starts from nothing.
    mix.dispose();
    status.set({ state: 'none' });
    slow.reject(new Error('the file is gone'));
    await expect(refresh).rejects.toThrow('the file is gone');
    expect(status.reading).toEqual({ state: 'none' });
    // What the worker finds later, and a refresh asked after that, do not touch it either.
    heard.report({ integratedLufs: -20, samplePeak: 0.1 });
    await mix.refreshLoudness();
    await mix.analyze();
    expect(status.reading).toEqual({ state: 'none' });
    expect(measured).toEqual([]);
    vi.restoreAllMocks();
  });

  it('reads Failed when the sound files of the clips cannot be decoded, so that Analyze now can be pressed again', async () => {
    reset();
    const { mix, status } = setUp({ normalize: -14 });
    decoding.mediaWaits.push(Promise.reject(new Error('no sound')));
    await expect(mix.analyze()).rejects.toThrow('no sound');
    expect(status.reading).toEqual({ state: 'failed' });
  });

  it('sends nothing to the worker once the mix is given up, whatever it was decoding', async () => {
    reset();
    // Still decoding the clips' sounds.
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const first = setUp({ normalize: -14 });
    const refresh = first.mix.refreshLoudness();
    await flush();
    first.mix.dispose();
    slow.resolve();
    await flush();
    // It asked for nothing more: the worker it would have measured with is gone.
    expect(decoding.asked).toEqual([]);
    await refresh;
    expect(first.measured).toEqual([]);
    expect(first.added).toEqual([]);

    // Still decoding the song and the samples of the whole mix.
    const second = setUp({ normalize: -14 });
    const analysis = second.mix.analyze();
    await untilMicrotasks(() => decoding.waiting.size > 0);
    second.mix.dispose();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.race([analysis, flush()]);
    await flush();
    expect(second.measured).toEqual([]);
    expect(second.added).toEqual([]);

    // A mixing that was decoding when the host went.
    reset();
    const third = setUp({ normalize: -14 });
    const mixing = third.mix.begin(0, 'seek', null);
    await flush();
    third.mix.dispose();
    decoding.waiting.get('song')!(pcm());
    decoding.waiting.get('hit')!(pcm());
    await Promise.race([mixing, flush()]);
    await flush();
    expect(third.begun).toEqual([]);
    expect(third.measured).toEqual([]);
    expect(third.added).toEqual([]);
  });

  it('plans no mixing once the mix is given up while the clips’ sounds were decoding', async () => {
    reset();
    const slow = deferred();
    decoding.mediaWaits.push(slow.promise);
    const { mix, begun, added } = setUp({ normalize: -14 });
    const mixing = mix.begin(0, 'seek', null);
    await flush();
    mix.dispose();
    slow.resolve();
    await flush();
    expect(decoding.asked).toEqual([]);
    await mixing;
    expect(begun).toEqual([]);
    expect(added).toEqual([]);
  });
});
