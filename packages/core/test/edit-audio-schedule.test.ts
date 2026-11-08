import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { FailAudioClip } from './edit-audio-fixtures.ts';
import { failAudio, levelAt, link, playTimeline, schedule } from './edit-audio-fixtures.ts';
import {
  audioTrack,
  element,
  FACTS,
  facts,
  fail,
  layoutWithMedia,
  media,
  playAudio,
  videoTrack,
} from './edit-fixtures.ts';

const HALF_POWER = Math.SQRT1_2;
/** Two clips cut at video time 2000: [0, 2000] then [5000, 9000]. */
const RANGES: [number, number][] = [
  [0, 2000],
  [5000, 9000],
];

const near = (value: number, expected: number, digits = 2): void =>
  expect(value).toBeCloseTo(expected, digits);

describe('audioSchedule: gameplay sound alone', () => {
  it('plays the range at the clip rate, with 20 ms fades at both ends', () => {
    const value = schedule(playTimeline([[1000, 4000]]));
    expect(value.durationMs).toBe(3000);
    expect(value.gameplay).toHaveLength(1);
    const [sound] = value.gameplay;
    expect(sound).toMatchObject({
      clipId: 's0',
      track: 'a',
      at: 0,
      duration: 3000,
      source: { from: 1000, rate: 1 },
      kind: 'play',
    });
    expect(sound!.level.constant).toBe(1);
    expect(sound!.level.curves).toHaveLength(2);
    expect(levelAt(sound!.level, 0)).toBe(0);
    near(levelAt(sound!.level, 10), 0.5);
    expect(levelAt(sound!.level, 1500)).toBe(1);
    near(levelAt(sound!.level, 2990), 0.5);
    expect(levelAt(sound!.level, 3000)).toBe(0);
    expect(sound!.stems).toStrictEqual({
      music: { constant: 1, curves: [] },
      hitsounds: { constant: 1, curves: [] },
      effects: { constant: 1, curves: [] },
    });
  });

  it('plays a double time clip over its video length', () => {
    const value = schedule(
      playTimeline([[3000, 6000]], [], 1.5),
      {},
      facts({ start: 0, end: 90_000, clockRate: 1.5 }),
    );
    expect(value.gameplay[0]).toMatchObject({
      at: 0,
      duration: 2000,
      source: { from: 3000, rate: 1.5 },
    });
    expect(value.durationMs).toBe(2000);
  });

  it('plays a sound without a link, out of sync or of another range as a clip of its own', () => {
    const base = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
    ]);
    const unlinked = { ...base, links: base.links.filter((l) => l.audio !== 's1') };
    const outOfSync = {
      ...base,
      links: [base.links[0]!, { ...base.links[1]!, sync: 300, fadesLinked: true }],
    };
    const otherRange = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
    ]);
    otherRange.audio[0]!.clips[1] = playAudio('s1', 2000, 5000, 8500);
    for (const value of [unlinked, outOfSync, otherRange]) {
      const [a, b] = schedule(value).gameplay;
      // Neither side is shaped by the crossfade: each keeps its range and fades 20 ms at its ends.
      expect(a).toMatchObject({ clipId: 's0', at: 0, duration: 2000 });
      expect(b!.at).toBe(2000);
      expect(levelAt(b!.level, 2000)).toBe(0);
      expect(levelAt(a!.level, 1999.99) < 0.01).toBe(true);
    }
  });

  it('keeps the ends of a clip shorter than 40 ms from fading past each other', () => {
    const value = schedule(
      playTimeline([[0, 500]], [], 10),
      {},
      facts({ start: 0, end: 90_000, clockRate: 10 }),
    );
    expect(value.gameplay[0]!.duration).toBe(50);
    near(levelAt(value.gameplay[0]!.level, 25), 1);
  });
});

describe('audioSchedule: cut', () => {
  it('crosses the sounds over 20 ms either side in equal power', () => {
    const [a, b] = schedule(playTimeline(RANGES)).gameplay;
    expect([a!.at, a!.duration]).toEqual([0, 2020]);
    expect([b!.at, b!.duration]).toEqual([1980, 4020]);
    // The borrowed parts continue the sources.
    expect(b!.source.from).toBe(5000 - 20);
    near(levelAt(a!.level, 1980), 1);
    near(levelAt(a!.level, 2000), HALF_POWER);
    expect(levelAt(a!.level, 2020)).toBeCloseTo(0, 6);
    expect(levelAt(b!.level, 1980)).toBeCloseTo(0, 6);
    near(levelAt(b!.level, 2000), HALF_POWER);
    near(levelAt(b!.level, 2020), 1);
    for (const t of [1985, 1995, 2000, 2010, 2015]) {
      const sum = levelAt(a!.level, t) ** 2 + levelAt(b!.level, t) ** 2;
      near(sum, 1, 2);
    }
  });

  it('does not borrow what the play does not have: that side is silent', () => {
    // The play ends where the first clip does, and starts where the second does.
    const play = facts({ start: 5000, end: 2000 });
    const [a, b] = schedule(playTimeline(RANGES), {}, play).gameplay;
    expect(a!.at + a!.duration).toBe(2000);
    expect(b!.at).toBe(2000);
    expect(b!.source.from).toBe(5000);
    // Cut short at the edge, a sound ends by a short fade, not at the crossfade's gain.
    expect(levelAt(a!.level, 2000)).toBe(0);
    expect(levelAt(a!.level, 1995)).toBeLessThan(HALF_POWER);
    expect(levelAt(b!.level, 2000)).toBe(0);
  });

  it('borrows only what is left of a play that nearly ends', () => {
    const play = facts({ start: 0, end: 2005 });
    const [a] = schedule(playTimeline(RANGES), {}, play).gameplay;
    expect(a!.at + a!.duration).toBe(2005);
  });

  it('crosses over a transition set shorter than two frames as a cut', () => {
    const value = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 200, align: 'center', fadeGameplaySound: false },
    ]);
    const [a] = schedule(value, { frameMs: 150 }).gameplay;
    expect(a!.at + a!.duration).toBe(2020);
  });
});

describe('audioSchedule: fade', () => {
  it('fades the left sound out over the first half and the right in over the second', () => {
    const [a, b] = schedule(
      playTimeline(RANGES, [
        { kind: 'fade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
      ]),
    ).gameplay;
    // Neither sound plays past the cut.
    expect(a!.at + a!.duration).toBe(2000);
    expect(b!.at).toBe(2000);
    expect(b!.source.from).toBe(5000);
    expect(levelAt(a!.level, 1400)).toBe(1);
    near(levelAt(a!.level, 1750), 0.5);
    expect(levelAt(a!.level, 2000)).toBe(0);
    expect(levelAt(b!.level, 2000)).toBe(0);
    near(levelAt(b!.level, 2250), 0.5);
    expect(levelAt(b!.level, 2500)).toBe(1);
  });
});

describe('audioSchedule: crossfade', () => {
  it('plays both sounds across the window in equal power', () => {
    const [a, b] = schedule(
      playTimeline(RANGES, [
        { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
      ]),
    ).gameplay;
    expect(a!.at + a!.duration).toBe(2500);
    expect(b!.at).toBe(1500);
    expect(b!.source.from).toBe(4500);
    near(levelAt(a!.level, 1500), 1);
    near(levelAt(a!.level, 2000), HALF_POWER);
    expect(levelAt(a!.level, 2500)).toBeCloseTo(0, 6);
    expect(levelAt(b!.level, 1500)).toBeCloseTo(0, 6);
    near(levelAt(b!.level, 2000), HALF_POWER);
    near(levelAt(b!.level, 2500), 1);
  });

  it('is silent where the picture holds a frame past the play', () => {
    // The first clip ends where the play does: the whole second half of the window is held.
    const play = facts({ start: 0, end: 2000 });
    const [a, b] = schedule(
      playTimeline(RANGES, [
        { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
      ]),
      {},
      play,
    ).gameplay;
    expect(a!.at + a!.duration).toBe(2000);
    expect(b!.at).toBe(1500);
    expect(levelAt(a!.level, 2000)).toBe(0);
  });

  it('is silent where the right picture holds before the play starts', () => {
    // The second clip starts 200 ms into the play: 300 of its 500 ms of lead are held.
    const value = playTimeline(
      [
        [0, 2000],
        [200, 4200],
      ],
      [{ kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false }],
    );
    const [a, b] = schedule(value, {}, facts({ start: 0, end: 100_000 })).gameplay;
    expect(a!.at + a!.duration).toBe(2500);
    expect(b!.at).toBe(1800);
    expect(b!.source.from).toBe(0);
    expect(levelAt(b!.level, 1800)).toBe(0);
  });

  it('shapes a sound by a join even when its neighbour is muted', () => {
    const value = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
    ]);
    const [track] = value.audio;
    const [first, second] = track!.clips;
    value.audio = [
      { ...track!, id: 'a0', muted: true, clips: [first!] },
      { ...track!, id: 'a1', clips: [second!] },
    ];
    const sounds = schedule(value).gameplay;
    expect(sounds.map((s) => s.clipId)).toEqual(['s1']);
    expect(sounds[0]!.at).toBe(1500);
  });

  it('shapes only sounds whose neighbour is also paired', () => {
    const value = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
    ]);
    value.links = value.links.filter((l) => l.audio !== 's1');
    const [a, b] = schedule(value).gameplay;
    expect(a!.at + a!.duration).toBe(2000);
    expect(b!.at).toBe(2000);
  });
});

describe('audioSchedule: fast-forward', () => {
  const FAR: [number, number][] = [
    [0, 2000],
    [40_000, 44_000],
  ];

  it('leaves the window silent, ramps 40 ms outside it and adds a whoosh', () => {
    const value = playTimeline(FAR, [{ kind: 'fastForward', speed: 16 }]);
    const sounds = schedule(value);
    const [a, b] = sounds.gameplay;
    // 38,000 ms at 16× fast: 38000 / 15 = 2533.3 ms, centred on 2000.
    const half = 38_000 / 15 / 2;
    near(a!.at + a!.duration, 2000 - half, 6);
    near(b!.at, 2000 + half, 6);
    // The right sound goes on as if it had played through the window.
    near(b!.source.from, 40_000 + half, 6);
    near(levelAt(a!.level, a!.at + a!.duration - 40), 1);
    expect(levelAt(a!.level, a!.at + a!.duration)).toBe(0);
    expect(levelAt(b!.level, b!.at)).toBe(0);
    near(levelAt(b!.level, b!.at + 40), 1);
    expect(sounds.oneShots).toHaveLength(1);
    expect(sounds.oneShots[0]).toMatchObject({
      sample: 'whoosh',
      offset: 0,
      level: { constant: 1, curves: [] },
    });
    near(sounds.oneShots[0]!.at, 2000 - half, 6);
    // The whoosh lasts as long as the window.
    near(sounds.oneShots[0]!.duration, 2 * half, 6);
  });

  it('plays a fast-forward over too short a gap as a cut', () => {
    const value = playTimeline(
      [
        [0, 2000],
        [2500, 4500],
      ],
      [{ kind: 'fastForward', speed: 8 }],
    );
    const sounds = schedule(value);
    expect(sounds.oneShots).toEqual([]);
    expect(sounds.gameplay[0]!.at + sounds.gameplay[0]!.duration).toBe(2020);
  });

  it('puts the whoosh on the track of the right sound when the left one is muted', () => {
    const value = playTimeline(FAR, [{ kind: 'fastForward', speed: 16 }]);
    const [track] = value.audio;
    value.audio = [
      { ...track!, id: 'a0', muted: true, clips: [track!.clips[0]!] },
      { ...track!, id: 'a1', volumeDb: -6, clips: [track!.clips[1]!] },
    ];
    const { oneShots } = schedule(value);
    expect(oneShots).toHaveLength(1);
    near(oneShots[0]!.level.constant, 10 ** (-6 / 20), 9);
  });

  it('has no whoosh when no sound of the join is mixed', () => {
    const value = playTimeline(FAR, [{ kind: 'fastForward', speed: 16 }], 1, {}, { muted: true });
    expect(schedule(value).oneShots).toEqual([]);
  });
});

describe('audioSchedule: time skip', () => {
  it('leaves the window silent and fades the right sound in over the last 500 ms of it', () => {
    const value = playTimeline(RANGES, [{ kind: 'timeJump', durationMs: 2000 }]);
    const [a, b] = schedule(value).gameplay;
    expect(a!.at + a!.duration).toBe(1000);
    expect(levelAt(a!.level, 1000)).toBe(0);
    near(levelAt(a!.level, 960), 1);
    // The window is [1000, 3000]; the right sound comes in from 2500, with the source where it would be.
    expect(b!.at).toBe(2500);
    expect(b!.source.from).toBe(5000 + 500);
    expect(levelAt(b!.level, 2500)).toBe(0);
    near(levelAt(b!.level, 2750), 0.5);
    expect(levelAt(b!.level, 3000)).toBe(1);
  });

  it('fades in over half of a window shorter than a second', () => {
    const value = playTimeline(RANGES, [{ kind: 'timeJump', durationMs: 600 }]);
    const [, b] = schedule(value).gameplay;
    expect(b!.at).toBe(2000);
    expect(levelAt(b!.level, 2300)).toBe(1);
  });

  it('does not add a whoosh', () => {
    const value = playTimeline(RANGES, [{ kind: 'timeJump', durationMs: 2000 }]);
    expect(schedule(value).oneShots).toEqual([]);
  });
});

describe('audioSchedule: failure', () => {
  function failing(style: 'classic' | 'freeze') {
    const sound: FailAudioClip = failAudio('fs', 5000, 1500);
    const value = playTimeline([[0, 5000]], [], 1, {
      video: [videoTrack('v', [fail('f', 5000)])],
    });
    value.video[0]!.clips = [
      ...playTimeline([[0, 5000]]).video[0]!.clips,
      { ...fail('f', 5000), style },
    ];
    value.audio[0]!.clips.push(sound);
    value.links.push(link('f', 'fs'));
    return schedule(value, {}, facts({ start: 0, end: 100_000, failTime: 4800 }));
  }

  it('plays the sound from the fail with the failsound at its start', () => {
    const value = failing('freeze');
    const sound = value.gameplay.find((s) => s.kind === 'fail')!;
    expect(sound).toMatchObject({ at: 5000, duration: 1500, source: { from: 4800, rate: 1 } });
    expect(value.oneShots).toEqual([
      {
        track: 'a',
        at: 5000,
        duration: 0,
        offset: 0,
        sample: 'failsound',
        level: { constant: 1, curves: [] },
      },
    ]);
  });

  /** The total gain of everything of the gameplay sound at video time `t` (the two parts of the join). */
  const totalAt = (value: ReturnType<typeof failing>, t: number): number =>
    value.gameplay
      .filter((s) => t >= s.at && t < s.at + s.duration)
      .reduce((sum, s) => sum + levelAt(s.level, t), 0);

  it('carries a freeze on from the gameplay sound without a fade in, then fades it out over 500 ms', () => {
    const value = failing('freeze');
    const [play, fail] = value.gameplay;
    // The gameplay sound ends at the fail with no fade out of its own.
    expect([play!.at, play!.duration]).toEqual([0, 5000]);
    expect(levelAt(play!.level, 4999.9)).toBe(1);
    expect(levelAt(fail!.level, 5000)).toBe(1);
    near(levelAt(fail!.level, 5250), 0.5);
    expect(levelAt(fail!.level, 5500)).toBe(0);
    // No jump and no gap in the sum across the join.
    for (const t of [4980, 4999.99, 5000, 5000.01]) near(totalAt(value, t), 1);
  });

  it('crosses a classic failure over 40 ms linearly and fades it out at its end', () => {
    const value = failing('classic');
    const [play, fail] = value.gameplay;
    expect([play!.at, play!.duration]).toEqual([0, 5040]);
    expect(levelAt(fail!.level, 5000)).toBe(0);
    expect(levelAt(fail!.level, 5040)).toBe(1);
    expect(levelAt(fail!.level, 5700)).toBe(1);
    expect(levelAt(fail!.level, 6500)).toBe(0);
    for (const t of [4990, 5000, 5010, 5020, 5030, 5040, 5100]) near(totalAt(value, t), 1);
    // The gameplay sound's source goes on past its range while it fades out.
    near(levelAt(play!.level, 5020), 0.5);
  });

  it('marks the classic failure to wind down, over its whole length, and nothing else', () => {
    const classic = failing('classic');
    expect(classic.gameplay.map((s) => s.windDown)).toEqual([null, { elapsed: 0, total: 1500 }]);
    expect(failing('freeze').gameplay.map((s) => s.windDown)).toEqual([null, null]);
  });

  it('moves a cut wind-down along its falling speed, not a steady one', () => {
    const facts4800 = facts({ start: 0, end: 100_000, failTime: 4800 });
    const value = playTimeline([[0, 5000]]);
    value.video[0]!.clips.push({ ...fail('f', 5000), style: 'classic' });
    value.audio[0]!.clips.push(failAudio('fs', 5000, 1500));
    value.links.push(link('f', 'fs'));
    const whole = schedule(value, {}, facts4800).gameplay.find((s) => s.kind === 'fail')!;
    const cut = schedule(
      value,
      { range: { start: 5300, end: 6000, fadeMs: 0 } },
      facts4800,
    ).gameplay.find((s) => s.kind === 'fail')!;
    expect(whole.source.from).toBe(4800);
    // The speed falls 1 → 0 over 1500 ms: 300 ms in, 300 − 300² / 3000 = 270 ms of the source passed.
    expect(cut.source.from).toBeCloseTo(4800 + 270, 9);
    expect(cut.windDown).toEqual({ elapsed: 300, total: 1500 });
    expect([cut.at, cut.duration]).toEqual([0, 700]);
  });

  it('fades a freeze in over 20 ms when no gameplay sound leads into it', () => {
    const sound = failAudio('fs', 5000, 1500);
    const value = playTimeline([[0, 5000]]);
    value.video[0]!.clips.push({ ...fail('f', 5000), style: 'freeze' });
    value.audio[0]!.clips[0] = { ...value.audio[0]!.clips[0]!, disabled: true };
    value.audio[0]!.clips.push(sound);
    value.links.push(link('f', 'fs'));
    const alone = schedule(value).gameplay.find((s) => s.kind === 'fail')!;
    expect(levelAt(alone.level, 5000)).toBe(0);
    expect(levelAt(alone.level, 5020)).toBeGreaterThan(0.9);
  });

  it('plays the failsound to its own end, however the failure sound fades out', () => {
    const sound = { ...failAudio('fs', 5000, 1500), fadeOutMs: 1000 };
    const value = playTimeline([[0, 5000]]);
    value.video[0]!.clips.push({ ...fail('f', 5000), style: 'classic' });
    value.audio[0]!.clips.push(sound);
    value.links.push(link('f', 'fs'));
    const planned = schedule(value, {}, facts({ start: 0, end: 100_000, failTime: 4800 }));
    // The failure sound itself fades out; the failsound has no fade that ends at 0.
    expect(levelAt(planned.gameplay.find((s) => s.kind === 'fail')!.level, 6500)).toBe(0);
    const { level } = planned.oneShots[0]!;
    expect(level.curves.every((curve) => curve.at(-1)?.gain !== 0)).toBe(true);
    expect(levelAt(level, 6400)).toBe(1);
    expect(levelAt(level, 9000)).toBe(1);
  });

  it('keeps the rest of the failsound when a range cuts into it', () => {
    const value = playTimeline([[0, 5000]]);
    value.video[0]!.clips.push({ ...fail('f', 5000), style: 'classic' });
    value.audio[0]!.clips.push(failAudio('fs', 5000, 1500));
    value.links.push(link('f', 'fs'));
    const cutAt = (start: number, end = 20_000) =>
      schedule(
        value,
        { range: { start, end, fadeMs: 0 } },
        facts({ start: 0, end: 100_000, failTime: 4800 }),
      ).oneShots;
    // Starting 300 ms in: it goes on from the start of the range, 300 ms of it gone.
    expect(cutAt(5300)).toMatchObject([{ sample: 'failsound', at: 0, offset: 300 }]);
    // Even after the failure effect has ended: the mixer drops it once the sample is over.
    expect(cutAt(6200, 6500)).toMatchObject([{ at: 0, offset: 1200 }]);
    // Starting before it, it keeps its place.
    expect(cutAt(4000)).toMatchObject([{ at: 1000, offset: 0 }]);
    // A range that ends before it starts leaves it out.
    expect(cutAt(0, 5000)).toEqual([]);
  });

  it('plays the failsound at the effects stem of the failure sound', () => {
    const sound = failAudio('fs', 5000, 1500);
    sound.stems.effectsDb = -6;
    const value = playTimeline([[0, 5000]]);
    value.video[0]!.clips.push(fail('f', 5000));
    value.audio[0]!.clips.push(sound);
    const { oneShots } = schedule(value);
    near(oneShots[0]!.level.constant, 10 ** (-6 / 20), 9);
  });
});

describe('audioSchedule: songs and media', () => {
  const ASSET: AssetRef = { sha256: 'a'.repeat(64), type: 'mp4', name: 'cam.mp4' };
  const ELEMENTS = new Map([['custom-video', { type: 'video' as const, asset: ASSET }]]);

  it('lists songs with their source position, speed and fades', () => {
    const value = playTimeline(RANGES, [], 1, {}, {});
    value.audio.push(
      audioTrack('m', [
        {
          id: 'song',
          kind: 'song',
          start: 500,
          disabled: false,
          name: null,
          gainDb: 0,
          fadeInMs: 1000,
          fadeOutMs: 0,
          volume: [],
          inPoint: 30_000,
          duration: 2000,
          speed: 'normal',
        },
      ]),
    );
    const { songs } = schedule(value);
    expect(songs).toHaveLength(1);
    expect(songs[0]).toMatchObject({
      clipId: 'song',
      at: 500,
      duration: 2000,
      from: 30_000,
      speed: 'normal',
    });
    near(levelAt(songs[0]!.level, 1000), 0.5);
    expect(levelAt(songs[0]!.level, 2000)).toBe(1);
  });

  it('plays a media clip of an element from the element file, and of an asset from the asset', () => {
    const value = playTimeline(RANGES);
    value.audio.push(
      audioTrack('m', [
        media('fromElement', 0, 3000, { inPoint: 700, loop: true }),
        media('fromAsset', 3000, 2000, { source: { kind: 'asset', asset: ASSET } }),
      ]),
    );
    const { media: sounds } = schedule(value, { elements: ELEMENTS });
    expect(sounds.map((s) => s.clipId)).toEqual(['fromElement', 'fromAsset']);
    expect(sounds[0]).toMatchObject({
      asset: ASSET,
      at: 0,
      duration: 3000,
      inPoint: 700,
      loop: true,
      silentDuring: [],
    });
    expect(sounds[1]).toMatchObject({ asset: ASSET, loop: false });
  });

  it('leaves out media of a missing file, a missing element, or an element that is not a video', () => {
    const value = playTimeline(RANGES);
    value.audio.push(audioTrack('m', [media('x', 0, 3000)]));
    expect(schedule(value, { elements: ELEMENTS, offline: new Set([ASSET.sha256]) }).media).toEqual(
      [],
    );
    expect(schedule(value).media).toEqual([]);
    const text = new Map([['custom-video', { type: 'text' as const, asset: ASSET }]]);
    expect(schedule(value, { elements: text }).media).toEqual([]);
    const noFile = new Map([['custom-video', { type: 'video' as const, asset: null }]]);
    expect(schedule(value, { elements: noFile }).media).toEqual([]);
    // A missing file does not touch the other sounds.
    expect(
      schedule(value, { elements: ELEMENTS, offline: new Set([ASSET.sha256]) }).gameplay,
    ).toHaveLength(2);
  });

  it('silences media in the fast-forwards and time skips of the track its picture follows', () => {
    const far: [number, number][] = [
      [0, 2000],
      [40_000, 44_000],
      [50_000, 54_000],
    ];
    const value = playTimeline(far, [
      { kind: 'fastForward', speed: 16 },
      { kind: 'timeJump', durationMs: 1000 },
    ]);
    value.video.push(
      videoTrack('ev', [element('e1', 'custom-video', 0, 10_000, { follows: 'v' })]),
    );
    value.video.push(
      videoTrack('free', [element('e2', 'custom-video', 0, 10_000, { follows: null })]),
    );
    value.audio.push(
      audioTrack('m', [media('m1', 0, 10_000)]),
      audioTrack('mf', [media('m2', 0, 10_000)]),
    );
    value.links.push(link('e1', 'm1'), link('e2', 'm2'));
    const sounds = schedule(value, { elements: ELEMENTS }).media;
    const followed = sounds.find((s) => s.clipId === 'm1')!;
    const half = 38_000 / 15 / 2;
    expect(followed.silentDuring).toHaveLength(2);
    near(followed.silentDuring[0]!.at, 2000 - half, 6);
    near(followed.silentDuring[0]!.duration, half * 2, 6);
    // The second join is a time skip of 1000 ms at the cut at 6000.
    expect(followed.silentDuring[1]).toEqual({ at: 5500, duration: 1000 });
    expect(sounds.find((s) => s.clipId === 'm2')!.silentDuring).toEqual([]);
  });

  it('does not silence media with no linked picture', () => {
    const value = playTimeline(RANGES, [{ kind: 'timeJump', durationMs: 1000 }]);
    value.audio.push(audioTrack('m', [media('m1', 0, 3000)]));
    expect(schedule(value, { elements: ELEMENTS }).media[0]!.silentDuring).toEqual([]);
  });
});

describe('audioSchedule: what is mixed', () => {
  it('leaves out muted tracks, tracks of muted groups and disabled clips', () => {
    const value = playTimeline(RANGES);
    const [track] = value.audio;
    value.groups = [
      {
        id: 'g',
        kind: 'audio',
        name: 'G',
        collapsed: false,
        locked: false,
        muted: true,
        adjust: { volumeDb: { value: 0, keys: [] } },
      },
    ];
    value.audio = [
      { ...track!, id: 'a', clips: [track!.clips[0]!, { ...track!.clips[1]!, disabled: true }] },
      { ...track!, id: 'muted', muted: true, clips: [media('mm', 0, 1000)] },
      { ...track!, id: 'grouped', group: 'g', clips: [media('mg', 0, 1000)] },
    ];
    const sounds = schedule(value, {
      elements: new Map([
        [
          'custom-video',
          { type: 'video', asset: { sha256: 'b'.repeat(64), type: 'mp4', name: 'x' } },
        ],
      ]),
    });
    expect(sounds.gameplay.map((s) => s.clipId)).toEqual(['s0']);
    expect(sounds.media).toEqual([]);
  });

  it('plays only the soloed tracks in the preview, and ignores solo in the export', () => {
    const value = playTimeline(RANGES);
    value.audio.push(
      audioTrack('b', [media('mb', 0, 1000)]),
      audioTrack('c', [media('mc', 0, 1000)]),
    );
    const elements = new Map([
      [
        'custom-video',
        {
          type: 'video' as const,
          asset: { sha256: 'c'.repeat(64), type: 'mp4' as const, name: 'x' },
        },
      ],
    ]);
    const solo = new Set(['b']);
    const preview = schedule(value, { preview: true, solo, elements });
    expect(preview.media.map((s) => s.clipId)).toEqual(['mb']);
    expect(preview.gameplay).toEqual([]);
    const output = schedule(value, { preview: false, solo, elements });
    expect(output.media.map((s) => s.clipId)).toEqual(['mb', 'mc']);
    expect(output.gameplay).toHaveLength(2);
    // The same preview with nothing soloed (or a track that is not there) mixes everything.
    expect(schedule(value, { preview: true, solo: new Set(), elements }).gameplay).toHaveLength(2);
    expect(
      schedule(value, { preview: true, solo: new Set(['nowhere']), elements }).gameplay,
    ).toHaveLength(2);
  });

  it('keeps a muted track out even when soloed', () => {
    const value = playTimeline(RANGES, [], 1, {}, { muted: true });
    expect(schedule(value, { preview: true, solo: new Set(['a']) }).gameplay).toEqual([]);
  });

  it('schedules nothing for a time line without pictures', () => {
    const value = playTimeline(RANGES);
    value.video = [];
    value.audio = [];
    expect(schedule(value)).toStrictEqual({
      durationMs: 0,
      master: [],
      gameplay: [],
      oneShots: [],
      songs: [],
      media: [],
    });
  });

  it('is as long as the last enabled clip, so a sound past the picture extends it', () => {
    const value = playTimeline(RANGES);
    value.audio[0]!.clips.push(playAudio('late', 7000, 0, 5000));
    const sounds = schedule(value);
    expect(sounds.durationMs).toBe(12_000);
    expect(sounds.gameplay.some((s) => s.clipId === 'late')).toBe(true);
    expect(sounds.gameplay.every((s) => s.at + s.duration <= 12_000 + 1e-9)).toBe(true);
  });

  it('does not count a disabled clip or track in its length', () => {
    const value = playTimeline(RANGES);
    value.audio[0]!.clips.push({ ...playAudio('late', 7000, 0, 5000), disabled: true });
    expect(schedule(value).durationMs).toBe(6000);
  });

  it('is the same for the same input', () => {
    const value = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
    ]);
    const first = schedule(value);
    expect(schedule(structuredClone(value))).toStrictEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
  });

  it('does not change its input', () => {
    const value = playTimeline(RANGES, [
      { kind: 'crossfade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
    ]);
    const copy = structuredClone(value);
    schedule(value);
    expect(value).toStrictEqual(copy);
  });
});

describe('audioSchedule: a built time line', () => {
  it('schedules each sound of the default time line once, in the length of its video', () => {
    const built = buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      layout: layoutWithMedia(),
      tracks: null,
      facts: FACTS,
    });
    const elements = new Map([
      [
        'custom-video',
        {
          type: 'video' as const,
          asset: { sha256: 'e'.repeat(64), type: 'mp4' as const, name: 'cam.mp4' },
        },
      ],
    ]);
    const sounds = schedule(built, { elements }, FACTS);
    const clips = built.audio.flatMap((track) => track.clips);
    const played = clips.filter((clip) => clip.kind === 'gameplayAudio');
    expect(sounds.gameplay.map((s) => s.clipId).sort()).toEqual(played.map((c) => c.id).sort());
    expect(sounds.songs.map((s) => s.clipId).sort()).toEqual(
      clips
        .filter((clip) => clip.kind === 'song')
        .map((c) => c.id)
        .sort(),
    );
    expect(sounds.media.map((s) => s.clipId).sort()).toEqual(
      clips
        .filter((clip) => clip.kind === 'media')
        .map((c) => c.id)
        .sort(),
    );
    const lastEnd = Math.max(
      ...built.video.flatMap((t) => t.clips.map((c) => clipEnd(c, built.clockRate))),
    );
    expect(sounds.durationMs).toBe(lastEnd);
    for (const sound of sounds.gameplay) {
      expect(sound.at).toBeGreaterThanOrEqual(0);
      expect(sound.at + sound.duration).toBeLessThanOrEqual(lastEnd + 1e-9);
    }
  });
});
