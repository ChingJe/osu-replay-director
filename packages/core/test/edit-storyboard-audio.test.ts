// The storyboard's sound clip in the audio schedule: which samples it plays, when, how fast and
// how loud, and where a sound is cut. The expected values follow osu!lazer (MIT):
//  - `DrawableStoryboardSample.Update` plays a sample when the storyboard's clock passes its
//    `StartTime` (`Time.Current - Elapsed <= StartTime <= Time.Current`): the video time at which
//    the clip's beatmap time reaches the sample's time. The clock is the beatmap's, so one before
//    where the clip starts (its in-point) is never passed by this clip.
//  - `ModRateAdjust.ApplyToSample` adds the rate's `SpeedChange` to the frequency of every sample
//    (`IApplicableToRate : IApplicableToAudio : IApplicableToSample`), storyboard ones included:
//    with DT a sample plays 1.5 times as fast, at a higher pitch.
//  - `SkinnableSound.updateSamples` sets `Volume = Math.Max(volume, MinimumSampleVolume) / 100.0`
//    (the minimum is 0) on osu!framework's volume, a `BindableDouble` held within 0 and 1: the
//    gain is the storyboard's volume, held within 0–100, over 100.
//  - `LegacyStoryboardDecoder` reads `Sample,time,layer,"path",volume` with 100 when the volume is
//    left out; the layers a clip draws play (the Fail layer is that of a failed play only).
import { describe, expect, it } from 'vitest';
import type { AudioSchedule } from '../src/edit/audio-schedule.ts';
import type {
  AudioClip,
  EditTimeline,
  FailClip,
  StoryboardAudioClip,
} from '../src/edit/edit-timeline.ts';
import { failSpans, storyboardTime } from '../src/edit/fail-clock.ts';
import { storyboardAudioClip } from '../src/edit/media-clips.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import type { StoryboardSampleFact } from '../src/storyboard/parts.ts';
import { failAudio, levelAt, schedule } from './edit-audio-fixtures.ts';
import { audioTrack, fail, facts, timeline, videoTrack } from './edit-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';

const sample = (time: number, path = 'a.wav', volume = 100, layer = 'Background') =>
  ({ time, path, volume, layer }) satisfies StoryboardSampleFact;

/** A play from 0 to 100 s at `clockRate` whose storyboard has `samples`. */
function playWith(samples: StoryboardSampleFact[], clockRate = 1): PlayFacts {
  return facts(
    { start: 0, end: 100_000, clockRate },
    { storyboard: { back: true, front: false, samples } },
  );
}

/** The storyboard's sound from beatmap time `inPoint`, as `sb`. */
function sound(
  start: number,
  duration: number,
  inPoint: number,
  change: Partial<StoryboardAudioClip> = {},
  id = 'sb',
): StoryboardAudioClip {
  return { id, ...storyboardAudioClip(start, duration, inPoint, 'builtin:a'), ...change };
}

function withSound(
  clips: AudioClip[],
  clockRate = 1,
  failure: FailClip | null = null,
  muted = false,
): EditTimeline {
  return timeline({
    clockRate,
    video: failure === null ? [] : [videoTrack('f', [failure])],
    audio: [audioTrack('t', clips, { muted })],
  });
}

const shotsOf = (value: AudioSchedule) => value.oneShots;

describe('the storyboard sound clip: when its samples play', () => {
  it("plays each sample where the clip's beatmap time reaches it, from the in-point on", () => {
    // The clip shows beatmap 10 000 at video 2000: a sample at 12 500 is passed at video 4500.
    const value = schedule(
      withSound([sound(2000, 10_000, 10_000)]),
      {},
      playWith([sample(9999), sample(10_000), sample(12_500, 'b.wav'), sample(19_999)]),
    );
    expect(shotsOf(value).map((shot) => [shot.at, shot.sample, shot.rate])).toEqual([
      // 9999 is before where the clip starts: its clock never passes it.
      [2000, { storyboard: 'a.wav' }, 1],
      [4500, { storyboard: 'b.wav' }, 1],
      [11_999, { storyboard: 'a.wav' }, 1],
    ]);
    expect(shotsOf(value)[0]).toMatchObject({
      track: 't',
      duration: 0,
      offset: 0,
      ignoreBeatmapHitsounds: false,
      skinId: 'builtin:a',
    });
  });

  it('plays none at or after the beatmap time the clip ends at', () => {
    // A later clip on another track makes the video go on past the clip's end.
    const base = withSound([sound(0, 5000, 10_000)]);
    const later = audioTrack('later', [sound(20_000, 5000, 90_000, {}, 'far')]);
    const value = schedule(
      { ...base, audio: [...base.audio, later] },
      {},
      playWith([sample(14_999), sample(15_000), sample(20_000)]),
    );
    expect(shotsOf(value).map((shot) => shot.at)).toEqual([4999]);
  });

  it("plays at the play's rate with DT, the pitch moving with it", () => {
    // Rate 1.5: beatmap 13 000 is 3000 ms after the in-point, 2000 ms of video.
    const value = schedule(
      withSound([sound(1000, 6000, 10_000)], 1.5),
      {},
      playWith([sample(13_000), sample(18_400), sample(19_000)], 1.5),
    );
    // 6000 ms of video cover beatmap 10 000 to 19 000 (not included).
    expect(shotsOf(value).map((shot) => [shot.at, shot.rate])).toEqual([
      [3000, 1.5],
      [6600, 1.5],
    ]);
    // HT: three quarters.
    const half = schedule(withSound([sound(0, 8000, 0)], 0.75), {}, playWith([sample(3000)], 0.75));
    expect(shotsOf(half).map((shot) => [shot.at, shot.rate])).toEqual([[4000, 0.75]]);
  });

  it('plays the layers a clip draws, not the Fail layer nor the video', () => {
    const layers = ['Background', 'Fail', 'Pass', 'Foreground', 'Overlay', 'Video', '3'];
    const value = schedule(
      withSound([sound(0, 10_000, 0)]),
      {},
      playWith(layers.map((layer, index) => sample(1000 + index, `${layer}.wav`, 100, layer))),
    );
    expect(shotsOf(value).map((shot) => shot.sample)).toEqual([
      { storyboard: 'Background.wav' },
      { storyboard: 'Pass.wav' },
      { storyboard: 'Foreground.wav' },
      { storyboard: 'Overlay.wav' },
      { storyboard: '3.wav' },
    ]);
  });

  it('plays the Fail layer in place of the Pass layer while the play is failing', () => {
    // As osu!lazer: a layer not shown in the play's state (health below half: failing) is silent.
    const both = (time: number) => [
      sample(time, `pass-${time}.wav`, 100, 'Pass'),
      sample(time, `fail-${time}.wav`, 100, 'Fail'),
    ];
    const value = schedule(
      withSound([sound(0, 10_000, 0)]),
      {},
      {
        ...playWith([...both(1000), ...both(3000)]),
        storyboardFailing: [{ start: 2000, end: 4000 }],
      },
    );
    expect(shotsOf(value).map((shot) => shot.sample)).toEqual([
      { storyboard: 'pass-1000.wav' },
      { storyboard: 'fail-3000.wav' },
    ]);
  });

  it('plays nothing from a muted track or a disabled clip, nor without samples', () => {
    const play = playWith([sample(1000)]);
    expect(shotsOf(schedule(withSound([sound(0, 5000, 0)], 1, null, true), {}, play))).toEqual([]);
    expect(shotsOf(schedule(withSound([sound(0, 5000, 0, { disabled: true })]), {}, play))).toEqual(
      [],
    );
    expect(shotsOf(schedule(withSound([sound(0, 5000, 0)]), {}, playWith([])))).toEqual([]);
  });
});

describe('the storyboard sound clip: how loud', () => {
  it("is the sample's volume (held within 0–100) over 100, times the clip's level", () => {
    const value = schedule(
      withSound([sound(0, 10_000, 0, { gainDb: -6 })]),
      {},
      playWith([sample(1000, 'a', 40), sample(2000, 'b', 0), sample(3000, 'c', 130)]),
    );
    const gain = 10 ** (-6 / 20);
    const [quiet, silent, loud] = shotsOf(value);
    expect(levelAt(quiet!.level, 1000)).toBeCloseTo(0.4 * gain, 12);
    expect(levelAt(silent!.level, 2000)).toBe(0);
    expect(levelAt(loud!.level, 3000)).toBeCloseTo(gain, 12);
  });

  it("follows the clip's volume line, its points in beatmap time", () => {
    // -12 dB at beatmap 0, 0 dB at beatmap 20 000; the clip plays at DT from beatmap 0.
    const volume = [
      { id: 'p', at: 0, db: -12 },
      { id: 'q', at: 20_000, db: 0 },
    ];
    const value = schedule(
      withSound([sound(0, 10_000, 0, { volume })], 1.5),
      {},
      playWith([sample(10_000)], 1.5),
    );
    const [shot] = shotsOf(value);
    // Beatmap 10 000 is video 6667, half-way along the line: -6 dB.
    expect(shot!.at).toBeCloseTo(10_000 / 1.5, 9);
    expect(levelAt(shot!.level, shot!.at)).toBeCloseTo(10 ** (-6 / 20), 6);
  });
});

describe('the storyboard sound clip: where a sound is cut', () => {
  it('ramps a sample still sounding at the end of its clip to silence over 40 ms', () => {
    const value = schedule(withSound([sound(0, 5000, 0)]), {}, playWith([sample(4000)]));
    const [shot] = shotsOf(value);
    expect(levelAt(shot!.level, 4960)).toBe(1);
    expect(levelAt(shot!.level, 4980)).toBeCloseTo(0.5, 12);
    expect(levelAt(shot!.level, 5000)).toBe(0);
  });

  it('does not cut a sample at a split that changed nothing', () => {
    const play = playWith([sample(1000), sample(4000), sample(6000), sample(9000)]);
    const whole = withSound([sound(0, 10_000, 0)]);
    const split = ok(whole, { op: 'split', clips: ['sb'], at: 5000, alone: false }).timeline;
    expect(split.audio[0]!.clips).toHaveLength(2);
    const strip = (value: AudioSchedule) =>
      shotsOf(value).map(({ at, sample: file, rate, level }) => ({
        at,
        file,
        rate,
        gains: [at, 4990, 5000, 5010, 9960, 9980, 10_000].map((t) => levelAt(level, t)),
      }));
    expect(strip(schedule(split, {}, play))).toEqual(strip(schedule(whole, {}, play)));
  });

  it('cuts at the end of a clip whose next one does not carry its time on', () => {
    // The second clip starts where the first ends but from another beatmap time.
    const value = schedule(
      withSound([sound(0, 5000, 0), sound(5000, 5000, 30_000, {}, 'sb2')]),
      {},
      playWith([sample(4000), sample(31_000)]),
    );
    const [first, second] = shotsOf(value);
    expect(first!.at).toBe(4000);
    expect(levelAt(first!.level, 5000)).toBe(0);
    expect(second!.at).toBe(6000);
  });

  it('starts a sample that a range cuts into that far in, in its own ms', () => {
    const clips = [sound(0, 8000, 0)];
    const play = playWith([sample(3000)], 1.5);
    // Beatmap 3000 is video 2000; a range from video 2400 cuts 400 ms of video, 600 of sample.
    const value = schedule(withSound(clips, 1.5), { range: { start: 2400, end: 5000 } }, play);
    expect(shotsOf(value).map((shot) => [shot.at, shot.offset, shot.rate])).toEqual([
      [0, 600, 1.5],
    ]);
  });
});

describe('the storyboard sound clip through a failure effect', () => {
  const FAIL_AT = 4000;
  const EFFECT_MS = 2000;
  const failure = (style: FailClip['style']): FailClip => ({
    ...fail('fx', FAIL_AT, EFFECT_MS),
    style,
  });

  it("still starts samples while the classic effect slows the clock, at the play's pitch", () => {
    const value = withSound([sound(0, 10_000, 0)], 1.5, failure('classic'));
    // The clock at the fail is 6000; it slows to a stop 1500 later (2000 × 1.5 / 2).
    const play = playWith([sample(5000), sample(6500), sample(7400), sample(7600)], 1.5);
    const shots = shotsOf(schedule(value, {}, play));
    expect(shots.map((shot) => shot.rate)).toEqual([1.5, 1.5, 1.5, 1.5]);
    const spans = failSpans(value);
    const clip = value.audio[0]!.clips[0]!;
    for (const [index, time] of [5000, 6500, 7400].entries()) {
      const at = shots[index]!.at;
      expect(at).toBeLessThanOrEqual(FAIL_AT + EFFECT_MS);
      expect(storyboardTime(clip as StoryboardAudioClip, at, 1.5, spans)).toBeCloseTo(time, 6);
    }
    // 7600 is past where the clock stopped: it plays after the effect, 100 beatmap ms on.
    expect(shots[3]!.at).toBeCloseTo(FAIL_AT + EFFECT_MS + 100 / 1.5, 6);
    // Nothing is cut by the classic effect.
    expect(levelAt(shots[2]!.level, FAIL_AT + EFFECT_MS)).toBe(1);
  });

  it('starts none in a freeze, cuts what sounds where it starts, and plays again after it', () => {
    const value = withSound([sound(0, 10_000, 0)], 1, failure('freeze'));
    const play = playWith([sample(3500), sample(4000), sample(4500)]);
    const shots = shotsOf(schedule(value, {}, play));
    // 3500 sounds when the clock stops at 4000: it falls silent over 40 ms.
    expect(shots[0]!.at).toBe(3500);
    expect(levelAt(shots[0]!.level, FAIL_AT)).toBe(1);
    expect(levelAt(shots[0]!.level, FAIL_AT + 20)).toBeCloseTo(0.5, 12);
    expect(levelAt(shots[0]!.level, FAIL_AT + 40)).toBe(0);
    // 4000 is where the clock stops; 4500 waits for the clock to go on after the effect.
    expect(shots.slice(1).map((shot) => shot.at)).toEqual([FAIL_AT, FAIL_AT + EFFECT_MS + 500]);
    // The one at the stop is cut there at once.
    expect(levelAt(shots[1]!.level, FAIL_AT + 40)).toBe(0);
    expect(levelAt(shots[2]!.level, FAIL_AT + EFFECT_MS + 600)).toBe(1);
  });

  it('starts nothing at the start of a clip that starts inside a freeze', () => {
    // The clock stands at the in-point until the effect ends; the sample there is not started.
    const value = withSound([sound(FAIL_AT + 500, 6000, 3000)], 1, failure('freeze'));
    const play = playWith([sample(3000), sample(3200)]);
    const shots = shotsOf(schedule(value, {}, play));
    expect(shots.map((shot) => shot.at)).toEqual([FAIL_AT + EFFECT_MS + 200]);
    expect(levelAt(shots[0]!.level, FAIL_AT + EFFECT_MS + 300)).toBe(1);
  });
});

describe('the one-shots of the failure sound beside it', () => {
  it('keep no rate of their own, as before the storyboard had sounds', () => {
    const value = withSound([sound(0, 10_000, 0), failAudio('fs', 5000, 1500)], 1.5);
    const shots = shotsOf(schedule(value, {}, playWith([sample(3000)], 1.5)));
    const failsound = shots.find((shot) => shot.sample === 'failsound')!;
    const storyboard = shots.find((shot) => shot.sample !== 'failsound')!;
    expect(Object.hasOwn(failsound, 'rate')).toBe(false);
    expect(storyboard.rate).toBe(1.5);
  });
});
