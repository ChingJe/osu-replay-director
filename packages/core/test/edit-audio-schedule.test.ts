import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { FailAudioClip } from './edit-audio-fixtures.ts';
import { failAudio, levelAt, link, playTimeline, schedule } from './edit-audio-fixtures.ts';
import {
  audioTrack,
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
      playTimeline([[3000, 6000]], 1.5),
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

  it('shapes a sound by its neighbour on the track, whatever it is linked to', () => {
    const base = playTimeline(RANGES);
    const unlinked = { ...base, links: [] };
    // Every clip of the play in one link.
    const together = {
      ...base,
      links: [
        {
          ...base.links[0]!,
          clips: [...base.links[0]!.clips, ...base.links[1]!.clips].sort(),
        },
      ],
    };
    for (const value of [base, unlinked, together]) {
      const [a, b] = schedule(value).gameplay;
      expect([a!.at, a!.duration]).toEqual([0, 2020]);
      expect([b!.at, b!.duration]).toEqual([1980, 4020]);
    }
  });

  it('keeps the ends of a clip shorter than 40 ms from fading past each other', () => {
    const value = schedule(
      playTimeline([[0, 500]], 10),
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
});

describe('audioSchedule: sounds that touch', () => {
  it('continues a sound seamlessly into the next stretch of the same source', () => {
    const [a, b] = schedule(
      playTimeline([
        [0, 2000],
        [2000, 5000],
      ]),
    ).gameplay;
    expect([a!.at, a!.duration]).toEqual([0, 2000]);
    expect([b!.at, b!.duration]).toEqual([2000, 3000]);
    expect(b!.source.from).toBe(2000);
    // No fade between them: the gain is 1 up to the join and from it.
    expect(levelAt(a!.level, 1999.9)).toBe(1);
    expect(levelAt(b!.level, 2000)).toBe(1);
    // The outer ends keep their 20 ms fades.
    expect(levelAt(a!.level, 0)).toBe(0);
    expect(levelAt(b!.level, 5000)).toBe(0);
  });

  it('crosses over sounds on different tracks as if each were alone', () => {
    const value = playTimeline(RANGES);
    const [track] = value.audio;
    const [first, second] = track!.clips;
    value.audio = [
      { ...track!, clips: [first!] },
      { ...track!, id: 'a2', clips: [second!] },
    ];
    const [a, b] = schedule(value).gameplay;
    expect([a!.at, a!.duration]).toEqual([0, 2000]);
    expect([b!.at, b!.duration]).toEqual([2000, 4000]);
    expect(levelAt(a!.level, 2000)).toBe(0);
    expect(levelAt(b!.level, 2000)).toBe(0);
  });

  it('plays sounds with a gap between them alone', () => {
    const value = playTimeline(RANGES);
    value.audio[0]!.clips[1]!.start = 2500;
    const [a, b] = schedule(value).gameplay;
    expect(a!.at + a!.duration).toBe(2000);
    expect(b!.at).toBe(2500);
  });

  it('does not cross over a neighbour that is disabled', () => {
    const value = playTimeline(RANGES);
    value.audio[0]!.clips[1]!.disabled = true;
    const [a] = schedule(value).gameplay;
    expect(a!.at + a!.duration).toBe(2000);
  });
});

describe('audioSchedule: failure', () => {
  function failing(style: 'classic' | 'freeze') {
    const sound: FailAudioClip = failAudio('fs', 5000, 1500);
    const value = playTimeline([[0, 5000]], 1, {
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
    const value = playTimeline([[0, 5000]]);
    value.audio[0]!.stems.effectsDb = -6;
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
    const value = playTimeline(RANGES, 1, {}, {});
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
    });
    expect(sounds[1]).toMatchObject({ asset: ASSET, loop: false });
  });

  it('carries the speed and keepPitch, and maps the volume line from source time through the speed', () => {
    const value = playTimeline(RANGES);
    value.audio.push(
      audioTrack('m', [
        media('fast', 1000, 4000, {
          inPoint: 2000,
          speed: 2,
          keepPitch: false,
          volume: [
            { id: 'p1', at: 2000, db: -60 },
            { id: 'p2', at: 6000, db: 0 },
          ],
        }),
      ]),
    );
    const { media: sounds } = schedule(value, { elements: ELEMENTS });
    expect(sounds[0]).toMatchObject({ speed: 2, keepPitch: false, inPoint: 2000, duration: 4000 });
    // Source 2000 is at video 1000 (the start), source 6000 at video 3000 (two video seconds on).
    near(levelAt(sounds[0]!.level, 1000), 0);
    near(levelAt(sounds[0]!.level, 3000), 1);
    near(levelAt(sounds[0]!.level, 2000), 10 ** (-30 / 20), 1);
  });

  it('moves the in-point by the cut times the speed when a range cuts into the clip', () => {
    const value = playTimeline(RANGES);
    value.audio.push(audioTrack('m', [media('fast', 1000, 4000, { inPoint: 2000, speed: 2 })]));
    const { media: sounds } = schedule(value, {
      elements: ELEMENTS,
      range: { start: 1500, end: 20_000, fadeMs: 0 },
    });
    // 500 video ms are cut off the front: 1000 file ms.
    expect(sounds[0]).toMatchObject({ at: 0, duration: 3500, inPoint: 3000, speed: 2 });
  });

  it('names the sound tracks a media clip plays: its stream, or the streams it mixes', () => {
    const value = playTimeline(RANGES);
    value.audio.push(
      audioTrack('m', [
        media('second', 0, 1000, { stream: 1 }),
        media('both', 1000, 1000, { stream: 0, streams: [0, 1] }),
      ]),
    );
    const { media: sounds } = schedule(value, { elements: ELEMENTS });
    expect(sounds.map((s) => s.streams)).toEqual([[1], [0, 1]]);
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
});

describe('audioSchedule: what is mixed', () => {
  it('leaves out muted tracks and disabled clips', () => {
    const value = playTimeline(RANGES);
    const [track] = value.audio;
    value.audio = [
      { ...track!, id: 'a', clips: [track!.clips[0]!, { ...track!.clips[1]!, disabled: true }] },
      { ...track!, id: 'muted', muted: true, clips: [media('mm', 0, 1000)] },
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
    const value = playTimeline(RANGES, 1, {}, { muted: true });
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
    const value = playTimeline(RANGES);
    const first = schedule(value);
    expect(schedule(structuredClone(value))).toStrictEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
  });

  it('does not change its input', () => {
    const value = playTimeline(RANGES);
    const copy = structuredClone(value);
    schedule(value);
    expect(value).toStrictEqual(copy);
  });
});

describe('audioSchedule: a built time line', () => {
  it('lets the songs follow the transitions of their cards: the first rises, the last falls, the results do both', () => {
    const rules = structuredClone(DEFAULT_TIMELINE_RULES);
    rules.intro.music = 'preview';
    const built = buildEditTimeline({
      rules,
      layout: layoutWithMedia(),
      tracks: null,
      facts: FACTS,
    });
    const { songs } = schedule(built, {}, FACTS);
    const [player, beatmap, results] = ['player-card', 'beatmap-card', 'results'].map((card) =>
      songs.find((song) => song.clipId === `${card}-music`)!,
    );
    // The first card's song rises over the 0.5 s dip at the start and goes on into the next card.
    expect(player!.level.curves).toEqual([
      [
        { at: player!.at, gain: 0 },
        { at: player!.at + 500, gain: 1 },
      ],
    ]);
    // The one before the play falls over the 1 s the card fades out.
    const end = beatmap!.at + beatmap!.duration;
    expect(beatmap!.level.curves).toEqual([
      [
        { at: end - 1000, gain: 1 },
        { at: end, gain: 0 },
      ],
    ]);
    // The results song rises over the results card's first second and falls over its last.
    const resultsEnd = results!.at + results!.duration;
    expect(results!.level.curves).toEqual([
      [
        { at: results!.at, gain: 0 },
        { at: results!.at + 1000, gain: 1 },
      ],
      [
        { at: resultsEnd - 1000, gain: 1 },
        { at: resultsEnd, gain: 0 },
      ],
    ]);
  });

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
