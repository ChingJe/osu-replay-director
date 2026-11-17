import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMELINE_RULES, audioSchedule, buildEditTimeline } from '@ord/core/edit';
import type { AudioSchedule, EditTimeline, PlayFacts } from '@ord/core/edit';
import { HitSoundFlags, defaultLayout, gainAt } from '@ord/core';
import type { AssetRef, GainCurve, HitSoundInfo } from '@ord/core';
import type { LoopSpan } from '../src/export/audio/loops.ts';
import type { Level } from '@ord/core/edit';
import { MEDIA_FADE_MS, mediaKey, planMix } from '../src/export/audio/mix-plan.ts';
import type { MixSources } from '../src/export/audio/mix-plan.ts';
import type { MixSoundAction } from '../src/export/audio/samples.ts';
import type { TimedSound } from '../src/playback/sounds.ts';

const INFO = {
  hitSound: 0,
  normalSet: 1,
  additionSet: 1,
  index: 0,
  volume: 50,
  filename: '',
} as HitSoundInfo;
void HitSoundFlags;

const FRAME_MS = 1000 / 60;

/** A play from 1 s to 61 s at DT's rate; a two-minute song. */
const FACTS: PlayFacts = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1.5 },
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
};

/** A hit sound every 100 ms of beatmap time over the play. */
const SOUNDS: TimedSound[] = Array.from({ length: 600 }, (_, i) => ({
  time: 1000 + i * 100,
  action: { type: 'hit', info: INFO },
}));

function samplesOf(action: MixSoundAction): { url: string; gain: number }[] {
  switch (action.type) {
    case 'hit':
      return [{ url: 'hit', gain: action.info.volume / 100 }];
    case 'tick':
      return [{ url: 'tick', gain: 1 }];
    case 'slide':
      return [{ url: 'slide', gain: action.info.volume / 100 }];
    case 'skin':
      return [{ url: action.name, gain: 1 }];
  }
}

function timeline(facts: PlayFacts = FACTS): EditTimeline {
  return buildEditTimeline({
    // With the song's preview under the intro cards, which the default rules do not have.
    rules: {
      ...DEFAULT_TIMELINE_RULES,
      intro: { ...DEFAULT_TIMELINE_RULES.intro, music: 'preview' },
    },
    layout: defaultLayout(),
    tracks: null,
    facts,
  });
}

function scheduleOf(
  value: EditTimeline,
  facts: PlayFacts = FACTS,
  range = null as null | { start: number; end: number },
) {
  return audioSchedule(value, facts, {
    preview: false,
    solo: new Set(),
    range: range === null ? null : { ...range, fadeMs: 0 },
    offline: new Set(),
    elements: new Map(),
    frameMs: FRAME_MS,
  });
}

function sources(schedule: AudioSchedule, extra: Partial<MixSources> = {}): MixSources {
  return {
    schedule,
    sounds: SOUNDS,
    loops: [],
    samplesOf,
    speed: { rate: 1.5, pitch: 1 },
    failSound: 'failsound',
    files: new Map(),
    mediaGain: () => 1,
    ...extra,
  };
}

/** The gain of a level at video time `at`. */
function levelAt(level: Level, at: number): number {
  return level.curves.reduce((product, curve) => product * gainAt(curve, at), level.constant);
}

describe('planMix', () => {
  it('turns the default time line into the gameplay music, the cards’ songs and the hit sounds', () => {
    const schedule = scheduleOf(timeline());
    const plan = planMix(sources(schedule));
    expect(plan.durationMs).toBe(schedule.durationMs);
    expect(plan.master).toBe(schedule.master);
    // One music cue per gameplay item and per song, in that order.
    expect(plan.music).toHaveLength(schedule.gameplay.length + schedule.songs.length);
    const play = schedule.gameplay[0]!;
    const cue = plan.music[0]!;
    expect(cue).toMatchObject({ at: play.at, duration: play.duration, from: play.source.from });
    expect(cue.speed).toEqual({ rate: 1.5, pitch: 1 });
    expect(cue.windDown).toBeUndefined();
    // No volume of the player's sliders is in the constant: 0 dB everywhere is exactly 1.
    expect(cue.level.constant).toBe(1);
  });

  it('places every hit sound of the play’s range at its beatmap time, on the hit sounds stem', () => {
    const schedule = scheduleOf(timeline());
    const play = schedule.gameplay[0]!;
    const plan = planMix(sources(schedule));
    const hits = plan.sounds.filter((sound) => sound.sample === 'hit');
    // The play covers beatmap 1000 .. 61000 (600 hits every 100 ms).
    expect(hits).toHaveLength(600);
    expect(hits[0]!.at).toBeCloseTo(play.at, 9);
    expect(hits[300]!.at).toBeCloseTo(play.at + 30_000 / 1.5, 6);
    // The sample's own gain 0.5, no other factor: 0 dB stems are exactly 1.
    expect(hits[0]!.level.constant).toBe(0.5);
  });

  it('leaves out the sounds outside the item’s source range', () => {
    const schedule = scheduleOf(timeline());
    const sounds = SOUNDS.filter((sound) => sound.time > 20_000 && sound.time <= 30_000);
    const plan = planMix(sources(schedule, { sounds }));
    // The whole play is one item: all of these are in it.
    expect(plan.sounds).toHaveLength(sounds.length);
    const outside: TimedSound[] = [
      { time: 500, action: { type: 'hit', info: INFO } },
      { time: 99_999, action: { type: 'hit', info: INFO } },
    ];
    expect(planMix(sources(schedule, { sounds: outside })).sounds).toHaveLength(0);
  });

  it('puts skin sounds on the effects stem and hit sounds on the hit sounds stem', () => {
    const value = timeline();
    for (const track of value.audio) {
      for (const clip of track.clips) {
        if (clip.kind === 'gameplayAudio' && clip.part === 'play') {
          clip.stems = { musicDb: -6, hitsoundsDb: -12, effectsDb: 6 };
        }
      }
    }
    const schedule = scheduleOf(value);
    const sounds: TimedSound[] = [
      { time: 5000, action: { type: 'hit', info: INFO } },
      { time: 6000, action: { type: 'skin', name: 'combobreak' } },
      { time: 7000, action: { type: 'skin', name: 'failsound' } },
    ];
    const plan = planMix(sources(schedule, { sounds }));
    const db = (dB: number) => 10 ** (dB / 20);
    const [hit, combo] = plan.sounds;
    expect(plan.sounds.map((sound) => sound.sample)).toEqual(['hit', 'combobreak']);
    expect(hit!.level.constant).toBeCloseTo(0.5 * db(-12), 12);
    expect(combo!.level.constant).toBeCloseTo(db(6), 12);
    expect(plan.music[0]!.level.constant).toBeCloseTo(db(-6), 12);
  });

  it('plays the slider and spinner loops over the item with their rates', () => {
    const schedule = scheduleOf(timeline());
    const play = schedule.gameplay[0]!;
    const loops: LoopSpan[] = [
      { kind: 'slide', start: 10_000, end: 11_500, info: INFO },
      {
        kind: 'spin',
        start: 20_000,
        end: 21_500,
        rates: [
          { time: 20_000, rate: 0.5 },
          { time: 21_000, rate: 1 },
        ],
      },
      // Partly outside the item: cut to it.
      { kind: 'slide', start: 60_000, end: 70_000, info: INFO },
    ];
    const plan = planMix(sources(schedule, { sounds: [], loops }));
    const [slide, spin, cut] = plan.sounds;
    expect(slide).toMatchObject({ sample: 'slide' });
    expect(slide!.at).toBeCloseTo(play.at + 9000 / 1.5, 6);
    expect(slide!.loopUntil).toBeCloseTo(play.at + 10_500 / 1.5, 6);
    expect(spin).toMatchObject({ sample: 'spinnerspin' });
    expect(Array.isArray(spin!.rate)).toBe(true);
    expect(cut!.loopUntil).toBeCloseTo(play.at + play.duration, 6);
  });

  it('winds the music down in a classic failure and plays the skin’s failsound', () => {
    const failing: PlayFacts = { ...FACTS, play: { ...FACTS.play, end: 30_000, failTime: 30_000 } };
    const value = buildEditTimeline({
      rules: {
        ...DEFAULT_TIMELINE_RULES,
        failure: { ...DEFAULT_TIMELINE_RULES.failure, style: 'classic' },
      },
      layout: defaultLayout(),
      tracks: null,
      facts: failing,
    });
    const schedule = scheduleOf(value, failing);
    const fail = schedule.gameplay.find((item) => item.kind === 'fail')!;
    const plan = planMix(sources(schedule, { sounds: [] }));
    const cue = plan.music.find((music) => music.at === fail.at)!;
    expect(cue.windDown).toEqual(fail.windDown);
    expect(cue.windDown).not.toBeNull();
    expect(cue.from).toBe(30_000);
    const failsound = plan.sounds.filter((sound) => sound.sample === 'failsound');
    expect(failsound.map((sound) => sound.at)).toEqual([fail.at]);
    // The hit sounds of the beatmap time the failure covers belong to the gameplay, not to it.
    const during = planMix(sources(schedule, { sounds: SOUNDS })).sounds.filter(
      (sound) => sound.sample === 'hit' && sound.at > fail.at + 50,
    );
    expect(during).toEqual([]);
    // Without the skin's file there is no failsound.
    expect(planMix(sources(schedule, { sounds: [], failSound: null })).sounds).toEqual([]);
    // A range that cuts into the failsound hands the mixer how much of it is gone.
    const cut = scheduleOf(value, failing, { start: fail.at + 300, end: fail.at + 5000 });
    const rest = planMix(sources(cut, { sounds: [] })).sounds.filter(
      (sound) => sound.sample === 'failsound',
    );
    expect(rest).toMatchObject([{ at: 0, offset: 300 }]);
  });

  it('plays the cards’ songs from their file time, at rate 1 or the play’s speed', () => {
    const schedule = scheduleOf(timeline());
    const plan = planMix(sources(schedule));
    const songs = plan.music.slice(schedule.gameplay.length);
    expect(songs.map((cue) => cue.speed)).toEqual(
      schedule.songs.map((song) =>
        song.speed === 'play' ? { rate: 1.5, pitch: 1 } : { rate: 1, pitch: 1 },
      ),
    );
    expect(songs.map((cue) => cue.from)).toEqual(schedule.songs.map((song) => song.from));
    // The first one starts at the preview point.
    expect(songs[0]!.from).toBe(30_000);
  });

  it('tags every cue with the audio track of the schedule entry it comes from', () => {
    const schedule = scheduleOf(timeline());
    const plan = planMix(sources(schedule));
    expect(plan.music.map((cue) => cue.track)).toEqual([
      ...schedule.gameplay.map((item) => item.track),
      ...schedule.songs.map((song) => song.track),
    ]);
    const game = new Set(schedule.gameplay.map((item) => item.track));
    expect(plan.sounds.length).toBeGreaterThan(0);
    expect(plan.sounds.every((cue) => cue.track !== undefined && game.has(cue.track))).toBe(true);
  });
});

describe('planMix media', () => {
  const FILE: AssetRef = { sha256: 'a'.repeat(64), type: 'mp4', name: 'cam.mp4' };

  function mediaSchedule(extra: Partial<AudioSchedule['media'][number]> = {}): AudioSchedule {
    return {
      durationMs: 60_000,
      master: [],
      gameplay: [],
      oneShots: [],
      songs: [],
      media: [
        {
          clipId: 'voice',
          track: 'voice-track',
          asset: FILE,
          at: 5000,
          duration: 10_000,
          inPoint: 2000,
          streams: [0],
          loop: false,
          speed: 1,
          keepPitch: true,
          level: { constant: 0.5, curves: [] },
          ...extra,
        },
      ],
    };
  }

  const files = new Map([[FILE.sha256, { sample: 'file', durationMs: 20_000 }]]);

  it('makes a cue for each sound track of a clip, each from its own sound', () => {
    const second = `${FILE.sha256}:1`;
    const both = new Map([...files, [second, { sample: 'file#1', durationMs: 18_000 }]]);
    const plan = planMix(
      sources(mediaSchedule({ streams: [0, 1] }), { files: both, mediaGain: () => 1 }),
    );
    expect(plan.media.map((cue) => cue.sample)).toEqual(['file', 'file#1']);
    // Only the tracks whose sound the mixer has are played.
    const first = planMix(sources(mediaSchedule({ streams: [1] }), { files, mediaGain: () => 1 }));
    expect(first.media).toEqual([]);
    expect(mediaKey(FILE.sha256, 0)).toBe(FILE.sha256);
    expect(mediaKey(FILE.sha256, 2)).toBe(`${FILE.sha256}:2`);
  });

  it('plays the file from its inPoint, ramping 40 ms at the start and the stop', () => {
    const plan = planMix(sources(mediaSchedule(), { files, mediaGain: () => 0.25 }));
    expect(plan.media).toHaveLength(1);
    const cue = plan.media[0]!;
    expect(cue).toMatchObject({
      track: 'voice-track',
      at: 5000,
      duration: 10_000,
      sample: 'file',
      from: 2000,
    });
    expect(cue.period).toBeUndefined();
    expect(cue.level.constant).toBe(0.5 * 0.25);
    expect(levelAt(cue.level, 5000)).toBe(0);
    expect(levelAt(cue.level, 5000 + MEDIA_FADE_MS)).toBe(0.125);
    expect(levelAt(cue.level, 15_000 - MEDIA_FADE_MS)).toBe(0.125);
    expect(levelAt(cue.level, 15_000)).toBe(0);
  });

  it('stops at the end of a file that does not loop, and wraps one that does', () => {
    const short = mediaSchedule({ inPoint: 15_000 });
    expect(planMix(sources(short, { files })).media[0]!.duration).toBe(5000);
    const past = mediaSchedule({ inPoint: 25_000 });
    expect(planMix(sources(past, { files })).media).toEqual([]);
    const looping = planMix(sources(mediaSchedule({ inPoint: 15_000, loop: true }), { files }));
    expect(looping.media[0]).toMatchObject({ duration: 10_000, period: 20_000 });
  });

  it('is silent past the end of a file when the clip is lengthened, and repeats it with Loop', () => {
    // The clip runs 50 s over a file 20 s long, from its start.
    const long = { inPoint: 0, duration: 50_000 };
    const once = planMix(sources(mediaSchedule(long), { files })).media[0]!;
    // The cue ends with the file: nothing sounds in the 30 s after it, and it does not repeat.
    expect([once.at, once.duration, once.period]).toEqual([5000, 20_000, undefined]);
    const looped = planMix(sources(mediaSchedule({ ...long, loop: true }), { files })).media[0]!;
    expect([looped.at, looped.duration, looped.period]).toEqual([5000, 50_000, 20_000]);
  });

  it('is silent for a file with no decoded sound', () => {
    expect(planMix(sources(mediaSchedule(), { files: new Map() })).media).toEqual([]);
  });

  it('keeps the clip’s own fades and volume line in its level', () => {
    const fade: GainCurve = [
      { at: 5000, gain: 0 },
      { at: 7000, gain: 1 },
    ];
    const plan = planMix(
      sources(mediaSchedule({ level: { constant: 1, curves: [fade] } }), { files }),
    );
    expect(levelAt(plan.media[0]!.level, 6000)).toBeCloseTo(0.5, 12);
  });
});

describe('planMix determinism', () => {
  it('gives the same plan for the same schedule', () => {
    const schedule = scheduleOf(timeline());
    const a = JSON.stringify(planMix(sources(schedule)));
    const b = JSON.stringify(planMix(sources(scheduleOf(timeline()))));
    expect(a).toBe(b);
  });

  it('plans a range as the same sounds as the whole, shifted', () => {
    const value = timeline();
    const whole = scheduleOf(value);
    const play = whole.gameplay[0]!;
    const start = Math.round(play.at + 4000);
    const ranged = scheduleOf(value, FACTS, { start, end: start + 6000 });
    expect(ranged.durationMs).toBe(6000);
    const wholePlan = planMix(sources(whole));
    const rangedPlan = planMix(sources(ranged));
    const inside = wholePlan.sounds.filter(
      (sound) => sound.at >= start + 100 && sound.at < start + 5900,
    );
    const cut = rangedPlan.sounds.filter((sound) => sound.at >= 100 && sound.at < 5900);
    expect(cut.map((sound) => sound.at)).toHaveLength(inside.length);
    cut.forEach((sound, index) => {
      expect(sound.at).toBeCloseTo(inside[index]!.at - start, 6);
    });
  });
});
