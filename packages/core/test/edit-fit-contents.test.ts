import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type {
  Animated,
  ClipTransform,
  EditTimeline,
  ElementClip,
  PlayfieldClip,
} from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay, fitTimelineToPlayWithMap } from '../src/edit/fit-play.ts';
import { firstProblem } from '../src/field-checks.ts';
import { CLIP_FILE, element, facts, videoTrack } from './edit-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

/** A time line cut for a play at `rate`, with the clips of `extra` on tracks of their own. */
function built(rate: number, extra: ElementClip[] = [], play = {}): EditTimeline {
  const value = buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: LONG_INTRO_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: facts({ clockRate: rate, ...play }),
  });
  for (const clip of extra) value.video.push(videoTrack(`track-${clip.id}`, [clip]));
  return value;
}

const allClips = (value: EditTimeline): { id: string }[] =>
  [...value.video, ...value.audio].flatMap((t) => t.clips as { id: string }[]);
const clipOf = <T>(value: EditTimeline, id: string): T =>
  allClips(value).find((c) => c.id === id) as never as T;
const playfield = (value: EditTimeline) => clipOf<PlayfieldClip>(value, 'playfield-1');

/** The opacity keys of `at` (ms from the clip's start), each with its own value so that none is mistaken for another. */
function opacityKeys(...at: number[]): ClipTransform['opacity'] {
  return {
    value: 1,
    keys: at.map((time, index) => ({
      id: `k${index + 1}`,
      at: time,
      value: (index + 1) / 10,
      curve: 'hold' as const,
    })),
  };
}

/**
 * Where video time `t` is in terms that a change of the rate leaves alone: before the play the
 * time itself, in the play its beatmap time, after it the time past its end.
 */
function placeOf(value: EditTimeline, t: number): number {
  const play = playfield(value);
  const end = clipEnd(play, value.clockRate);
  if (t < play.start) return t;
  if (t <= end) return 1e7 + play.inPoint + (t - play.start) * value.clockRate;
  return 2e7 + (t - end);
}

/** The places of a clip's start and end and of each key, as the time line says them. */
function placesOf(value: EditTimeline, id: string): number[] {
  const clip = clipOf<ElementClip>(value, id);
  const rate = value.clockRate;
  return [
    placeOf(value, clip.start),
    placeOf(value, clipEnd(clip, rate)),
    ...clip.transform.opacity.keys.map((key) => placeOf(value, clip.start + key.at)),
  ];
}

const keysOf = (value: EditTimeline, id: string) =>
  clipOf<ElementClip>(value, id).transform.opacity.keys.map((key) => key.at);

/** Clips of four places for a play of 60 s of beatmap time that starts at 10 s of video, with keys. */
function withClips(rate: number): EditTimeline {
  const length = 60_000 / rate;
  const value = built(rate);
  const start = 10_000;
  const clips = [
    // Over the whole play, as a HUD element is.
    element('cover', 'text', start, length, {
      replay: { inPoint: 1000 },
      transform: {
        ...element('x', 'text', 0, 1).transform,
        opacity: opacityKeys(-500, 0, 20_000 / rate, length, length + 700),
      },
    }),
    // A picture in the middle of the play.
    element('middle', 'text', start + 12_345 / rate, 3000, {
      transform: {
        ...element('x', 'text', 0, 1).transform,
        opacity: opacityKeys(-100, 500, 2500, 4000),
      },
    }),
    // A clip over the end of the play and into the results.
    element('across', 'text', start + length - 5000, 12_000, {
      transform: { ...element('x', 'text', 0, 1).transform, opacity: opacityKeys(0, 3000, 8000) },
    }),
    // A clip before the play.
    element('before', 'text', 2000, 3000, {
      transform: { ...element('x', 'text', 0, 1).transform, opacity: opacityKeys(0, 1000) },
    }),
    // A clip after the play, in the results.
    element('after', 'text', start + length + 1000, 3000, {
      transform: { ...element('x', 'text', 0, 1).transform, opacity: opacityKeys(100, 2000) },
    }),
  ];
  for (const clip of clips) value.video.push(videoTrack(`track-${clip.id}`, [clip]));
  return value;
}

const CASES = [
  { from: 1, to: 1.3 },
  { from: 1.5, to: 0.75 },
  { from: 0.75, to: 1 },
] as const;

describe('fitTimelineToPlay: what is inside a clip when the rate changes', () => {
  for (const { from, to } of CASES) {
    describe(`from ${from} to ${to}`, () => {
      const before = withClips(from);
      const fitted = fitTimelineToPlay(before, onePlay(facts({ clockRate: to })));

      it('is a time line that passes the checks', () => {
        expect(
          firstProblem(() =>
            checkEditTimeline(fitted, 'timeline', { looks: 'stored', assets: [CLIP_FILE] }),
          ),
        ).toBe(null);
      });

      for (const id of ['cover', 'middle', 'across', 'before', 'after']) {
        it(`keeps the edges and every key of "${id}" at the same place`, () => {
          const was = placesOf(before, id);
          const now = placesOf(fitted, id);
          expect(now).toHaveLength(was.length);
          for (const [index, place] of was.entries()) {
            expect(Math.abs(now[index]! - place)).toBeLessThanOrEqual(1);
          }
        });
        it(`keeps the keys of "${id}" in strict order`, () => {
          const keys = keysOf(fitted, id);
          for (let i = 1; i < keys.length; i++) expect(keys[i]!).toBeGreaterThan(keys[i - 1]!);
        });
      }

      it('leaves a clip before the play and its keys where they were', () => {
        expect(clipOf<ElementClip>(fitted, 'before')).toStrictEqual(
          clipOf<ElementClip>(before, 'before'),
        );
      });

      it('moves a clip after the play as a whole, its keys the same from its start', () => {
        expect(keysOf(fitted, 'after')).toStrictEqual(keysOf(before, 'after'));
        const play = playfield(fitted);
        expect(clipOf<ElementClip>(fitted, 'after').start).toBeCloseTo(clipEnd(play, to) + 1000, 6);
      });

      it('gives the marks the same places through the map', () => {
        const result = fitTimelineToPlayWithMap(before, onePlay(facts({ clockRate: to })));
        const play = playfield(before);
        const end = clipEnd(play, from);
        for (const t of [3000, play.start + 7_000 / from, end - 1, end + 2500]) {
          expect(
            Math.abs(placeOf(result.timeline, result.map(t)) - placeOf(before, t)),
          ).toBeLessThanOrEqual(1);
        }
      });
    });
  }

  it('keeps the volume line of the play’s sound on the same sound time', () => {
    const value = built(1);
    const sound = clipOf<{ volume: { id: string; at: number; db: number }[]; inPoint: number }>(
      value,
      'gameplay-audio-1',
    );
    sound.volume = [
      { id: 'p1', at: 5000, db: -6 },
      { id: 'p2', at: 30_000, db: 0 },
    ];
    const fitted = fitTimelineToPlay(value, onePlay(facts({ clockRate: 1.3 })));
    const after = clipOf<typeof sound & { start: number }>(fitted, 'gameplay-audio-1');
    // The points are in the sound's own time (beatmap ms), so they are the same ones.
    expect(after.volume).toStrictEqual(sound.volume);
    expect(after.inPoint).toBe(sound.inPoint);
  });
});

describe('fitTimelineToPlay: when the rate stays', () => {
  const animated = (): Animated<number> => opacityKeys(-1234.567, 0.1 + 0.2, 33_333.333, 55_555.5);
  const mark = (value: EditTimeline) =>
    [...value.video, ...value.audio].flatMap((track) =>
      (track.clips as { transform?: ClipTransform; volume?: unknown }[]).map(
        (clip) => [clip.transform?.opacity.keys, clip.volume] as const,
      ),
    );

  for (const [name, play] of [
    ['mods that change no speed', {}],
    ['the intro skipped', { start: 6500 }],
    ['the intro back', { start: 0 }],
    ['a failed play', { failTime: 40_000 }],
  ] as const) {
    it(`keeps every key and volume point bit for bit with ${name}`, () => {
      const value = built(1.5, [
        element('cover', 'text', 10_000, 40_000, {
          replay: { inPoint: 1000 },
          transform: { ...element('x', 'text', 0, 1).transform, opacity: animated() },
        }),
        element('middle', 'text', 20_001.7, 3000, {
          transform: { ...element('x', 'text', 0, 1).transform, opacity: animated() },
        }),
      ]);
      const fitted = fitTimelineToPlayWithMap(value, onePlay(facts({ clockRate: 1.5, ...play })));
      expect(mark(fitted.timeline)).toStrictEqual(mark(value));
      // The map leaves a time alone as well: nothing about the marks moves with the rate.
      for (const t of [0, 12_345.678, 33_333.333, 99_999]) expect(fitted.map(t)).toBe(t);
    });
  }
});

describe('fitTimelineToPlay: the beatmap’s video', () => {
  /** A video clip over the play at `speed`, on the beatmap video track or on another one. */
  function withVideo(rate: number, speed: number, onBeatmapTrack: boolean): EditTimeline {
    const value = built(rate);
    const play = playfield(value);
    const clip = element('video-1', 'video', play.start + 500, 30_000 / rate, {
      media: { inPoint: 1234, speed },
    });
    value.video.push(
      videoTrack('video-track', [clip], onBeatmapTrack ? { beatmapVideo: true } : {}),
    );
    return value;
  }

  /** The file time shown at beatmap time `beatmapMs`. */
  function fileTimeAt(value: EditTimeline, beatmapMs: number): number {
    const play = playfield(value);
    const clip = clipOf<ElementClip>(value, 'video-1');
    const t = play.start + (beatmapMs - play.inPoint) / value.clockRate;
    return clip.media.inPoint + (t - clip.start) * clip.media.speed;
  }

  for (const { from, to } of CASES) {
    it(`plays at the new rate from the same place, ${from} to ${to}`, () => {
      const value = withVideo(from, from, true);
      const fitted = fitTimelineToPlay(value, onePlay(facts({ clockRate: to })));
      expect(clipOf<ElementClip>(fitted, 'video-1').media.speed).toBe(to);
      expect(clipOf<ElementClip>(fitted, 'video-1').media.inPoint).toBe(1234);
      for (const beatmapMs of [8000, 15_000, 29_000]) {
        expect(
          Math.abs(fileTimeAt(fitted, beatmapMs) - fileTimeAt(value, beatmapMs)),
        ).toBeLessThanOrEqual(1);
      }
    });
  }

  it('leaves a speed the user set on the beatmap video alone', () => {
    const fitted = fitTimelineToPlay(withVideo(1.5, 2, true), onePlay(facts({ clockRate: 0.75 })));
    expect(clipOf<ElementClip>(fitted, 'video-1').media.speed).toBe(2);
  });

  it('leaves a video of the user on another track alone, whatever its speed', () => {
    const fitted = fitTimelineToPlay(
      withVideo(1.5, 1.5, false),
      onePlay(facts({ clockRate: 0.75 })),
    );
    expect(clipOf<ElementClip>(fitted, 'video-1').media.speed).toBe(1.5);
  });

  it('follows only a video: a picture or text on the beatmap video track keeps its speed', () => {
    const value = built(1.5);
    const play = playfield(value);
    const text = element('text-1', 'text', play.start + 500, 10_000, {
      media: { inPoint: 0, speed: 1.5 },
    });
    value.video.push(videoTrack('video-track', [text], { beatmapVideo: true }));
    const fitted = fitTimelineToPlay(value, onePlay(facts({ clockRate: 0.75 })));
    expect(clipOf<ElementClip>(fitted, 'text-1').media.speed).toBe(1.5);
  });

  it('keeps the speed with the same rate', () => {
    const fitted = fitTimelineToPlay(
      withVideo(1.5, 1.5, true),
      onePlay(facts({ clockRate: 1.5, start: 6500 })),
    );
    expect(clipOf<ElementClip>(fitted, 'video-1').media.speed).toBe(1.5);
  });
});

describe('fitTimelineToPlay: keys the map brings together', () => {
  it('keeps them in strict order and within the limits of a key', () => {
    // With the intro skipped and a new rate, the first seconds of the clip's range are cut away:
    // the keys inside them all land at the clip's new start.
    const value = built(1, [
      element('cover', 'text', 10_000, 60_000, {
        replay: { inPoint: 1000 },
        transform: {
          ...element('x', 'text', 0, 1).transform,
          opacity: opacityKeys(0, 100, 200, 30_000),
        },
      }),
    ]);
    const fitted = fitTimelineToPlay(value, onePlay(facts({ clockRate: 1.3, start: 6000 })));
    const keys = keysOf(fitted, 'cover');
    expect(keys).toHaveLength(4);
    for (let i = 1; i < keys.length; i++) expect(keys[i]!).toBeGreaterThan(keys[i - 1]!);
    expect(
      firstProblem(() =>
        checkEditTimeline(fitted, 'timeline', { looks: 'stored', assets: [CLIP_FILE] }),
      ),
    ).toBe(null);
  });
});
