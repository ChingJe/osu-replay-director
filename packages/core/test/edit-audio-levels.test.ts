import { describe, expect, it } from 'vitest';
import {
  dbGain,
  groupVolumeGain,
  GROUP_GAIN_STEP_MS,
  volumeLineGain,
} from '../src/edit/audio-levels.ts';
import type { AudioClip, SongClip } from '../src/edit/edit-timeline.ts';
import { audioGroup, key, levelAt, playTimeline, schedule } from './edit-audio-fixtures.ts';
import { audioTrack, song } from './edit-fixtures.ts';

const near = (value: number, expected: number, digits = 3): void =>
  expect(value).toBeCloseTo(expected, digits);

/** A song of 20 s from 0 with extra fields, on a time line with 20 s of pictures. */
function withSong(
  extra: Partial<SongClip> = {},
  track: Partial<ReturnType<typeof audioTrack>> = {},
) {
  const value = playTimeline([[0, 20_000]]);
  value.audio = [audioTrack('m', [{ ...song('song', 0, 30_000, 20_000), ...extra }], track)];
  value.links = [];
  return value;
}

describe('dbGain', () => {
  it('is exactly 1 at 0 dB, exactly 0 at -60 dB and below, and 10^(dB/20) between', () => {
    expect(Object.is(dbGain(0), 1)).toBe(true);
    expect(dbGain(-60)).toBe(0);
    expect(dbGain(-80)).toBe(0);
    expect(dbGain(-6)).toBe(10 ** (-6 / 20));
    expect(dbGain(12)).toBe(10 ** (12 / 20));
  });
});

describe('audioSchedule: levels multiply', () => {
  it('is exactly 1 with no curve when everything is 0 dB', () => {
    const [entry] = schedule(withSong()).songs;
    expect(entry!.level).toStrictEqual({ constant: 1, curves: [] });
  });

  it('multiplies the track, the clip gain and the audio group', () => {
    const value = withSong({ gainDb: 6 }, { volumeDb: -3, group: 'g' });
    value.groups = [audioGroup('g', { adjust: { volumeDb: { value: -4, keys: [] } } })];
    const [entry] = schedule(value).songs;
    expect(entry!.level.curves).toEqual([]);
    expect(entry!.level.constant).toBe(dbGain(-3) * dbGain(6) * dbGain(-4));
  });

  it('puts the stems of a gameplay sound in their own levels', () => {
    const value = playTimeline([[0, 4000]]);
    const clip = value.audio[0]!.clips[0]! as AudioClip & { stems: Record<string, number> };
    clip.stems = { musicDb: -6, hitsoundsDb: 3, effectsDb: -60 };
    const [sound] = schedule(value).gameplay;
    expect(sound!.stems.music).toStrictEqual({ constant: dbGain(-6), curves: [] });
    expect(sound!.stems.hitsounds).toStrictEqual({ constant: dbGain(3), curves: [] });
    expect(sound!.stems.effects).toStrictEqual({ constant: 0, curves: [] });
    expect(sound!.level.constant).toBe(1);
  });

  it('fades a clip in and out over its length', () => {
    const [entry] = schedule(withSong({ fadeInMs: 2000, fadeOutMs: 4000 })).songs;
    expect(levelAt(entry!.level, 0)).toBe(0);
    near(levelAt(entry!.level, 1000), 0.5);
    expect(levelAt(entry!.level, 2000)).toBe(1);
    expect(levelAt(entry!.level, 16_000)).toBe(1);
    near(levelAt(entry!.level, 18_000), 0.5);
    expect(levelAt(entry!.level, 20_000)).toBe(0);
  });

  it('makes a clip gain of -60 dB silence', () => {
    const [entry] = schedule(withSong({ gainDb: -60 })).songs;
    expect(entry!.level.constant).toBe(0);
  });
});

describe('audioSchedule: volume line', () => {
  const points = [
    { id: 'p1', at: 31_000, db: 0 },
    { id: 'p2', at: 33_000, db: -12 },
  ];

  it('is straight in dB between points and holds the ends', () => {
    const [entry] = schedule(withSong({ volume: points })).songs;
    expect(levelAt(entry!.level, 500)).toBe(1);
    expect(levelAt(entry!.level, 1000)).toBe(1);
    near(levelAt(entry!.level, 2000), dbGain(-6), 3);
    near(levelAt(entry!.level, 2500), dbGain(-9), 3);
    near(levelAt(entry!.level, 3000), dbGain(-12), 5);
    near(levelAt(entry!.level, 10_000), dbGain(-12), 5);
  });

  it('adds to the clip gain', () => {
    const [entry] = schedule(withSong({ gainDb: -6, volume: points })).songs;
    near(levelAt(entry!.level, 0), dbGain(-6), 6);
    near(levelAt(entry!.level, 3000), dbGain(-18), 5);
  });

  it('reads the points of a song at the play speed in the play speed', () => {
    const value = playTimeline([[0, 30_000]], [], 1.5, {}, {});
    value.audio = [
      audioTrack('m', [
        {
          ...song('song', 0, 10_000, 5000, 'play'),
          volume: [
            { id: 'p', at: 13_000, db: -12 },
            { id: 'q', at: 16_000, db: -12 },
          ],
        },
      ]),
    ];
    // Source 13,000 is 3,000 ms into the song, which plays at 1.5×: video time 2,000.
    const [entry] = schedule(value).songs;
    expect(levelAt(entry!.level, 1000)).toBe(1 * dbGain(-12));
    expect(entry!.level.constant).toBe(dbGain(-12));
  });

  it('turns a line at one value into a constant', () => {
    const flat = [
      { id: 'a', at: 31_000, db: -6 },
      { id: 'b', at: 32_000, db: -6 },
    ];
    const [entry] = schedule(withSong({ volume: flat })).songs;
    expect(entry!.level).toStrictEqual({ constant: dbGain(-6), curves: [] });
  });

  it('reads the points of a failure sound as ms from its start', () => {
    const value = playTimeline([[0, 5000]]);
    value.video[0]!.clips.push({
      id: 'f',
      kind: 'fail',
      start: 5000,
      disabled: false,
      name: null,
      style: 'classic',
      duration: 1500,
      transform: value.video[0]!.clips[0]!.transform,
    });
    value.audio[0]!.clips.push({
      id: 'fs',
      kind: 'gameplayAudio',
      start: 5000,
      disabled: false,
      name: null,
      gainDb: 0,
      fadeInMs: 0,
      fadeOutMs: 0,
      volume: [
        { id: 'p', at: 0, db: 0 },
        { id: 'q', at: 1000, db: -60 },
      ],
      stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
      part: 'fail',
      duration: 1500,
    });
    const sound = schedule(value).gameplay.find((entry) => entry.clipId === 'fs')!;
    near(levelAt(sound.level, 5500), dbGain(-30), 2);
    expect(levelAt(sound.level, 6000)).toBe(0);
  });
});

describe('audioSchedule: audio group volume', () => {
  it('has a point at every keyframe and one every 5 ms between keyframes of different values', () => {
    const value = withSong({}, { group: 'g' });
    value.groups = [
      audioGroup('g', {
        adjust: { volumeDb: { value: 0, keys: [key('k1', 1000, 0), key('k2', 1100, -12)] } },
      }),
    ];
    const [entry] = schedule(value).songs;
    expect(entry!.level.constant).toBe(1);
    expect(entry!.level.curves).toHaveLength(1);
    const curve = entry!.level.curves[0]!;
    const times = curve.map((point) => point.at);
    // The window's ends, the keys, and a point every 5 ms between the keys.
    expect(times[0]).toBe(0);
    expect(times[times.length - 1]).toBe(20_000);
    expect(times).toContain(1000);
    expect(times).toContain(1100);
    const between = times.filter((at) => at > 1000 && at < 1100);
    expect(between).toEqual(Array.from({ length: 19 }, (_, i) => 1005 + 5 * i));
    expect(GROUP_GAIN_STEP_MS).toBe(5);
    for (const point of curve) {
      const expected = dbGain(-12 * Math.min(1, Math.max(0, (point.at - 1000) / 100)));
      near(point.gain, expected, 12);
    }
    near(levelAt(entry!.level, 1050), dbGain(-6), 3);
    expect(levelAt(entry!.level, 1100)).toBe(dbGain(-12));
    expect(levelAt(entry!.level, 5000)).toBe(dbGain(-12));
  });

  it('makes no curve of keyframes that are all 0 dB', () => {
    const value = withSong({}, { group: 'g' });
    value.groups = [
      audioGroup('g', {
        adjust: { volumeDb: { value: 0, keys: [key('k1', 1000, 0), key('k2', 2000, 0)] } },
      }),
    ];
    expect(schedule(value).songs[0]!.level).toStrictEqual({ constant: 1, curves: [] });
  });

  it('holds the value of a hold keyframe until the next, then jumps', () => {
    const group = audioGroup('g', {
      adjust: {
        volumeDb: {
          value: 0,
          keys: [{ id: 'k1', at: 1000, value: -12, curve: 'hold' }, key('k2', 2000, 0)],
        },
      },
    });
    const { constant, curve } = groupVolumeGain(group, 0, 5000);
    expect(constant).toBe(1);
    const at = (t: number) => curve.find((point) => point.at === t)?.gain;
    expect(at(1000)).toBe(dbGain(-12));
    expect(at(1999)).toBe(dbGain(-12));
    expect(at(2000)).toBe(1);
    expect(curve.some((point) => point.at > 1000 && point.at < 1999)).toBe(false);
  });

  it('is only sampled over the span the sound covers', () => {
    const group = audioGroup('g', {
      adjust: { volumeDb: { value: 0, keys: [key('k1', 0, 0), key('k2', 600_000, -12)] } },
    });
    const { curve } = groupVolumeGain(group, 1000, 1030);
    expect(curve.map((point) => point.at)).toEqual([1000, 1005, 1010, 1015, 1020, 1025, 1030]);
  });
});

describe('volumeLineGain', () => {
  it('keeps the span without points as no change', () => {
    expect(volumeLineGain([], (t) => t, 0, 100)).toStrictEqual({ constant: 1, curve: [] });
  });
});

describe('audioSchedule: range', () => {
  const base = () => {
    const value = playTimeline(
      [
        [0, 2000],
        [5000, 9000],
      ],
      [{ kind: 'crossfade', durationMs: 1000 }],
    );
    value.audio.push(audioTrack('m', [{ ...song('song', 500, 30_000, 4000), fadeInMs: 1000 }]));
    return value;
  };

  it('cuts the span out of the whole schedule and starts it at 0', () => {
    const value = base();
    const whole = schedule(value);
    const part = schedule(value, { range: { start: 1800, end: 4000 } });
    expect(part.durationMs).toBe(2200);
    expect(part.gameplay.map((s) => s.clipId)).toEqual(['s0', 's1']);
    for (const sound of part.gameplay) {
      const full = whole.gameplay.find((s) => s.clipId === sound.clipId)!;
      const start = Math.max(full.at, 1800);
      const end = Math.min(full.at + full.duration, 4000);
      expect(sound.at).toBeCloseTo(start - 1800, 9);
      expect(sound.duration).toBeCloseTo(end - start, 9);
      expect(sound.source.from).toBeCloseTo(
        full.source.from + (start - full.at) * full.source.rate,
        9,
      );
      for (const t of [1800, 2000, 2400, 3000, 3999]) {
        near(levelAt(sound.level, t - 1800), levelAt(full.level, t), 12);
      }
    }
    const song = part.songs[0]!;
    expect(song).toMatchObject({ at: 0, duration: 2200, from: 30_000 + 1300 });
    near(levelAt(song.level, 0), levelAt(whole.songs[0]!.level, 1800), 12);
  });

  it('leaves out what is outside and cuts the sounds off at the end', () => {
    const value = base();
    const part = schedule(value, { range: { start: 3000, end: 3500 } });
    expect(part.gameplay.map((s) => s.clipId)).toEqual(['s1']);
    expect(part.gameplay[0]).toMatchObject({ at: 0, duration: 500 });
    expect(part.songs).toHaveLength(1);
    expect(part.songs[0]).toMatchObject({ at: 0, duration: 500, from: 32_500 });
    expect(schedule(value, { range: { start: 4600, end: 5000 } }).songs).toEqual([]);
    expect(part.durationMs).toBe(500);
  });

  it('keeps the one-shots inside the range and puts them at their time from its start', () => {
    const value = playTimeline(
      [
        [0, 2000],
        [40_000, 44_000],
      ],
      [{ kind: 'fastForward', speed: 16 }],
    );
    const whole = schedule(value);
    const at = whole.oneShots[0]!.at;
    expect(schedule(value, { range: { start: at + 1, end: 5000 } }).oneShots).toEqual([]);
    const part = schedule(value, { range: { start: at, end: 5000 } });
    expect(part.oneShots).toHaveLength(1);
    expect(part.oneShots[0]!.at).toBe(0);
  });

  it('cuts silent windows of media to the range', () => {
    const value = playTimeline(
      [
        [0, 2000],
        [40_000, 44_000],
      ],
      [{ kind: 'timeJump', durationMs: 1000 }],
    );
    value.video.push({
      ...value.video[0]!,
      id: 'ev',
      clips: [
        {
          id: 'e1',
          kind: 'element',
          start: 0,
          disabled: false,
          name: null,
          elementId: 'custom-video',
          duration: 6000,
          follows: 'v',
          media: { inPoint: 0 },
          transform: value.video[0]!.clips[0]!.transform,
        },
      ],
    });
    value.audio.push(
      audioTrack('m', [
        {
          id: 'm1',
          kind: 'media',
          start: 0,
          disabled: false,
          name: null,
          gainDb: 0,
          fadeInMs: 0,
          fadeOutMs: 0,
          volume: [],
          source: { kind: 'element', elementId: 'custom-video' },
          inPoint: 0,
          duration: 6000,
          loop: false,
        },
      ]),
    );
    value.links.push({ id: 'link-e1', video: 'e1', audio: 'm1', sync: 0 });
    const elements = new Map([
      [
        'custom-video',
        {
          type: 'video' as const,
          asset: { sha256: 'd'.repeat(64), type: 'mp4' as const, name: 'x' },
        },
      ],
    ]);
    const whole = schedule(value, { elements }).media[0]!;
    expect(whole.silentDuring).toEqual([{ at: 1500, duration: 1000 }]);
    const part = schedule(value, { elements, range: { start: 2000, end: 5000 } }).media[0]!;
    expect(part.silentDuring).toEqual([{ at: 0, duration: 500 }]);
    expect(part.at).toBe(0);
    expect(part.inPoint).toBe(2000);
    expect(part.duration).toBe(3000);
  });

  it('clamps the range to the video and refuses an empty or malformed one', () => {
    const value = base();
    expect(schedule(value, { range: { start: -500, end: 1_000_000 } }).durationMs).toBe(6000);
    expect(schedule(value, { range: { start: 7000, end: 9000 } })).toStrictEqual({
      durationMs: 0,
      gameplay: [],
      oneShots: [],
      songs: [],
      media: [],
    });
    expect(() => schedule(value, { range: { start: 100, end: 100 } })).toThrow(RangeError);
    expect(() => schedule(value, { range: { start: 100, end: 50 } })).toThrow(RangeError);
    expect(() => schedule(value, { range: { start: Number.NaN, end: 50 } })).toThrow(RangeError);
  });

  it('is the same schedule as the whole one when the range is the whole video', () => {
    const value = base();
    expect(schedule(value, { range: { start: 0, end: 6000 } })).toStrictEqual(schedule(value));
  });
});
