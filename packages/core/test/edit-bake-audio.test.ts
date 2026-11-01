import { describe, expect, it } from 'vitest';
import type { AudioClip, AudioGroup, EditTimeline } from '../src/edit/edit-timeline.ts';
import { clipOf, ok, refused, scenario } from './edit-ops-fixtures.ts';
import { audioTrack, playAudio, song, timeline } from './edit-fixtures.ts';
import { FRAME, keyed, LINEAR, levelOf } from './edit-bake-fixtures.ts';

function voices(
  volumeDb: AudioGroup['adjust']['volumeDb'],
  extra: Partial<AudioGroup> = {},
): EditTimeline {
  const base = scenario();
  base.groups = [
    {
      id: 'voices',
      kind: 'audio',
      name: 'Voices',
      collapsed: false,
      locked: false,
      muted: false,
      adjust: { volumeDb },
      ...extra,
    },
  ];
  base.audio[0]!.group = 'voices';
  base.audio[1]!.group = 'voices';
  return base;
}

const leave = (track: string) => ({
  op: 'moveTracks' as const,
  tracks: [track],
  index: 0,
  group: null,
});
const ungroup = { op: 'ungroup' as const, group: 'voices' };

/** The most the level of `clipId` differs between two time lines at the frames of `from`–`to` ms. */
function worstGap(
  before: EditTimeline,
  after: EditTimeline,
  clipId: string,
  from: number,
  to: number,
): number {
  let worst = 0;
  for (let t = from; t < to; t += FRAME / 2) {
    worst = Math.max(worst, Math.abs(levelOf(before, clipId, t) - levelOf(after, clipId, t)));
  }
  return worst;
}

describe('bake: a constant volume', () => {
  it('adds to the track’s volume', () => {
    const before = voices({ value: -6, keys: [] });
    before.audio[1]!.volumeDb = 2;
    const result = ok(before, ungroup).timeline;
    expect(result.audio.map((track) => track.volumeDb)).toStrictEqual([-6, -4]);
    expect(worstGap(before, result, 'm1', 30_000, 38_000)).toBe(0);
  });

  it('adds to every clip’s gain when the sum would leave the track’s range', () => {
    const before = voices({ value: 6, keys: [] });
    before.audio[1]!.volumeDb = 10;
    before.audio[1]!.clips[0]!.gainDb = 3;
    const result = ok(before, ungroup).timeline;
    expect(result.audio[1]!.volumeDb).toBe(10);
    expect(clipOf(result, 'm1')!).toMatchObject({ gainDb: 9 });
    expect(worstGap(before, result, 'm1', 30_000, 38_000)).toBe(0);
  });

  it('adds a cut to the clips when the track is already low', () => {
    const before = voices({ value: -30, keys: [] });
    before.audio[1]!.volumeDb = -40;
    const result = ok(before, ungroup).timeline;
    expect(result.audio[1]!.volumeDb).toBe(-40);
    expect(clipOf(result, 'm1')!).toMatchObject({ gainDb: -30 });
    expect(worstGap(before, result, 'm1', 30_000, 38_000)).toBe(0);
  });

  it('makes the track silent when the group is, and leaves a silent track alone', () => {
    const before = voices({ value: -60, keys: [] });
    before.audio[0]!.volumeDb = -60;
    before.audio[1]!.volumeDb = 5;
    const result = ok(before, ungroup).timeline;
    expect(result.audio.map((track) => track.volumeDb)).toStrictEqual([-60, -60]);
  });

  it('refuses a gain it cannot hold, and a locked track', () => {
    const loud = voices({ value: 12, keys: [] });
    loud.audio[1]!.volumeDb = 12;
    loud.audio[1]!.clips[0]!.gainDb = 20;
    expect(refused(loud, ungroup)).toBe(
      'The volume of ‘Voices’ pushes ‘Video sound’ out of range; lower its gain first',
    );
    const locked = voices({ value: -6, keys: [] });
    locked.audio[1]!.locked = true;
    expect(refused(locked, leave('voice'))).toBe('A2 is locked');
  });
});

describe('bake: a moving volume', () => {
  const clip = (timeline: EditTimeline, id: string) => clipOf(timeline, id) as AudioClip;

  it('adds the group’s straight segments to the clip’s volume line, exactly', () => {
    const before = voices(
      keyed(0, [
        [0, 0],
        [34_000, -12],
        [60_000, -3],
      ]),
    );
    // The clip already has a line of its own, in the file's time (the file starts at 0 here).
    clip(before, 'm1').volume = [
      { id: 'a', at: 2000, db: -2 },
      { id: 'b', at: 6000, db: 4 },
    ];
    const result = ok(before, leave('voice')).timeline;
    const points = clip(result, 'm1').volume;
    // Points at the clip's ends (0 and 8 s of the file), its own two, and the group's key at 34 s (4 s in).
    expect(points.map((p) => p.at)).toStrictEqual([0, 2000, 4000, 6000, 8000]);
    expect(worstGap(before, result, 'm1', 30_000, 38_000)).toBeLessThan(1e-9);
  });

  it('works in the source time of a clip played at the play’s rate', () => {
    const line = timeline({
      clockRate: 2,
      audio: [audioTrack('music', [song('s', 1000, 10_000, 20_000, 'play')], { group: 'v' })],
      groups: [
        {
          id: 'v',
          kind: 'audio',
          name: 'V',
          collapsed: false,
          locked: false,
          muted: false,
          adjust: {
            volumeDb: keyed(0, [
              [1000, 0],
              [6000, -10],
            ]),
          },
        },
      ],
    });
    const result = ok(line, { op: 'ungroup', group: 'v' }).timeline;
    // 1 s of video is 2 s of the song: the keys sit at 10 000 and 20 000 in the song.
    expect(clip(result, 's').volume.map((p) => [p.at, p.db])).toStrictEqual([
      [10_000, 0],
      [20_000, -10],
      [50_000, -10],
    ]);
    expect(worstGap(line, result, 's', 1000, 21_000)).toBeLessThan(1e-9);
  });

  it('works in the beatmap time of the game sound of a play at a rate', () => {
    const line = timeline({
      clockRate: 2,
      audio: [audioTrack('game', [playAudio('pa', 1000, 4000, 24_000)], { group: 'v' })],
      groups: [
        {
          id: 'v',
          kind: 'audio',
          name: 'V',
          collapsed: false,
          locked: false,
          muted: false,
          adjust: {
            volumeDb: keyed(0, [
              [1000, 0],
              [6000, -10],
            ]),
          },
        },
      ],
    });
    const result = ok(line, { op: 'ungroup', group: 'v' }).timeline;
    // 10 s of video is 20 s of the beatmap: the keys sit 2 s and 12 s after the start of its range.
    expect(clip(result, 'pa').volume.map((p) => [p.at, p.db])).toStrictEqual([
      [4000, 0],
      [14_000, -10],
      [24_000, -10],
    ]);
  });

  it('samples a curve with only one control point on the diagonal too', () => {
    const before = voices(
      keyed(
        0,
        [
          [30_000, 0],
          [38_000, -20],
        ],
        [0.3, 0.3, 0.7, 0.2],
      ),
    );
    const result = ok(before, leave('voice')).timeline;
    let worst = 0;
    for (let t = 30_000; t < 38_000; t += FRAME) {
      worst = Math.max(worst, Math.abs(levelOf(before, 'm1', t) - levelOf(result, 'm1', t)));
    }
    expect(worst).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(clip(result, 'm1').volume.length).toBeGreaterThan(3);
  });

  it('samples a curve that is not straight, within 0.05 dB at every frame', () => {
    const before = voices(
      keyed(
        0,
        [
          [30_000, 0],
          [38_000, -20],
        ],
        [0.65, 0, 0.35, 1],
      ),
    );
    const result = ok(before, leave('voice')).timeline;
    const points = clip(result, 'm1').volume;
    expect(points.length).toBeGreaterThan(3);
    expect(points.length).toBeLessThan(80);
    let worst = 0;
    for (let t = 30_000; t < 38_000; t += FRAME) {
      worst = Math.max(worst, Math.abs(levelOf(before, 'm1', t) - levelOf(result, 'm1', t)));
    }
    expect(worst).toBeLessThanOrEqual(0.05 + 1e-9);
  });

  it('samples a step (a hold) as a short ramp, within the tolerance at every frame', () => {
    const before = voices(
      keyed(
        0,
        [
          [30_000, 0],
          [34_000, -20],
          [38_000, 0],
        ],
        'hold',
      ),
    );
    const result = ok(before, leave('voice')).timeline;
    let worst = 0;
    for (let t = 30_000; t < 38_000; t += FRAME) {
      worst = Math.max(worst, Math.abs(levelOf(before, 'm1', t) - levelOf(result, 'm1', t)));
    }
    expect(worst).toBeLessThanOrEqual(0.05 + 1e-9);
  });

  it('leaves a clip with a constant level as one point', () => {
    const before = voices(
      keyed(-3, [
        [0, -3],
        [90_000, -3],
      ]),
    );
    const result = ok(before, leave('voice')).timeline;
    expect(clip(result, 'm1').volume).toStrictEqual([{ id: 'p1', at: 0, db: -3 }]);
  });

  it('refuses a level a point cannot hold, too many points, and a locked track', () => {
    const loud = voices(
      keyed(0, [
        [0, 0],
        [90_000, 12],
      ]),
    );
    clip(loud, 'm1').volume = [{ id: 'a', at: 0, db: 20 }];
    expect(refused(loud, leave('voice'))).toBe(
      'The volume of ‘Voices’ pushes ‘Video sound’ out of range; lower its volume line first',
    );
    const many = voices(
      keyed(
        0,
        Array.from({ length: 260 }, (_, n): [number, number] => [
          30_000 + n * 30,
          n % 2 === 0 ? 0 : -6,
        ]),
        LINEAR,
      ),
    );
    clip(many, 'm1').volume = Array.from({ length: 260 }, (_, n) => ({
      id: `q${n}`,
      at: 15 + n * 30,
      db: n % 2 === 0 ? -6 : 0,
    }));
    expect(refused(many, leave('voice'))).toBe(
      'Too many volume points to bake ‘Video sound’; simplify the group animation first',
    );
    const locked = voices(
      keyed(0, [
        [0, 0],
        [90_000, -12],
      ]),
    );
    locked.audio[1]!.locked = true;
    expect(refused(locked, leave('voice'))).toBe('A2 is locked');
  });

  it('gives the game sound of a play the same treatment', () => {
    const before = voices(
      keyed(0, [
        [0, 0],
        [21_000, -12],
      ]),
    );
    const result = ok(before, leave('game')).timeline;
    expect(worstGap(before, result, 'pa1', 0, 20_000)).toBeLessThan(1e-9);
  });
});
