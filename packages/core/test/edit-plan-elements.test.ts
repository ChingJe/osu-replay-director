import { describe, expect, it } from 'vitest';
import type { ElementClipType } from '../src/edit/edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import {
  CLIP_FILE,
  element,
  fail,
  gameplay,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { input, kinds, layersAt, ofKind, ramp } from './edit-plan-fixtures.ts';
import type { LayerOf } from './edit-plan-fixtures.ts';

const reads = (inPoint: number) => ({ replay: { inPoint } });

/**
 * Main: a card, a play, a failure effect; a HUD on the card (the result) and a HUD level with
 * the play (it reads the replay from the play's start); a text that reads nothing.
 */
function withHud(extra: Partial<EditTimeline> = {}) {
  return input(
    timeline({
      video: [
        videoTrack('main', [
          scene('card', 0, 3000, { scene: 'playerCard', inPoint: 200 }),
          gameplay('g', 3000, 0, 10_000),
          fail('fx', 13_000, 1500),
        ]),
        videoTrack('hud', [
          element('h0', 'score', 0, 3000),
          element('h1', 'score', 3000, 10_000, reads(0)),
        ]),
        videoTrack('free', [element('f1', 'text', 0, 20_000)]),
      ],
      ...extra,
    }),
  );
}

describe('framePlanAt: elements that read the replay', () => {
  const value = withHud();

  it('read the result where they read no replay', () => {
    const layers = layersAt(value, 1000);
    expect(kinds(layers)).toEqual(['scene', 'element', 'element']);
    expect(layers[1]).toMatchObject({ clipId: 'h0', track: 1, data: { kind: 'result' } });
    expect(layers[2]).toMatchObject({ clipId: 'f1', data: { kind: 'result' } });
  });

  it('read the session of the playfield they are level with, at the same beatmap time', () => {
    const layers = layersAt(value, 5000);
    expect(kinds(layers)).toEqual(['play', 'element', 'element']);
    const play = layers[0] as LayerOf<'play'>;
    expect(play.session).toBe('replay:-3000');
    expect(layers[1]).toMatchObject({
      clipId: 'h1',
      data: { kind: 'replay', time: play.time, session: play.session },
    });
    expect(play.time).toBe(2000);
    expect(layers[2]).toMatchObject({ clipId: 'f1', data: { kind: 'result' } });
  });

  it('stand on their own: a disabled playfield track does not take them away', () => {
    expect(kinds(layersAt(value, 13_500))).toEqual(['fail', 'element']);
    expect(layersAt(value, 13_500)[1]).toMatchObject({ clipId: 'f1' });
    expect(kinds(layersAt(value, 16_000))).toEqual(['element']);
    const off = withHud();
    off.timeline.video[0]!.disabled = true;
    expect(layersAt(off, 5000).map((layer) => layer.kind === 'element' && layer.clipId)).toEqual([
      'h1',
      'f1',
    ]);
    const clipOff = withHud();
    clipOff.timeline.video[0]!.clips[1]!.disabled = true;
    expect(layersAt(clipOff, 5000).map((layer) => layer.track)).toEqual([1, 2]);
    // Its session is still the one it reads, with no playfield drawing it.
    expect(layersAt(clipOff, 5000)[0]).toMatchObject({
      data: { kind: 'replay', time: 2000, session: 'replay:-3000' },
    });
  });

  it('read a session of their own when they are out of step with the playfield', () => {
    const slipped = withHud();
    (slipped.timeline.video[1]!.clips[1] as { replay: { inPoint: number } }).replay.inPoint = 500;
    const layers = layersAt(slipped, 5000);
    const play = layers[0] as LayerOf<'play'>;
    const hud = layers[1] as LayerOf<'element'>;
    expect(hud.data).toEqual({ kind: 'replay', time: 2500, session: 'replay:-2500' });
    expect(hud.data.kind === 'replay' && hud.data.session).not.toBe(play.session);
  });

  it('hold the end of the replay when they run past it', () => {
    const past = input(
      timeline({
        video: [videoTrack('hud', [element('h', 'score', 0, 5000, reads(98_000))])],
        playExtent: { start: 0, end: 100_000 },
      }),
    );
    expect(layersAt(past, 4000)[0]).toMatchObject({ data: { kind: 'replay', time: 100_000 } });
  });
});

describe('framePlanAt: elements across a cut', () => {
  it('reads on in its own session while the playfield goes on in another', () => {
    const value = across();
    const before = layersAt(value, 9800);
    const after = layersAt(value, 10_000);
    expect(before[1]).toMatchObject({ data: { kind: 'replay', time: 9800, session: 'replay:0' } });
    expect(after[1]).toMatchObject({ data: { kind: 'replay', time: 10_000, session: 'replay:0' } });
    expect(ofKind(before, 'play')[0]).toMatchObject({ clipId: 'a', session: 'replay:0' });
    expect(ofKind(after, 'play')[0]).toMatchObject({ clipId: 'b', session: 'replay:10000' });
  });
});

/** a, b (touching) on Main and a HUD that reads the replay from the start of a. */
const across = () =>
  withHud({
    video: [
      videoTrack('main', [gameplay('a', 0, 0, 10_000), gameplay('b', 10_000, 20_000, 30_000)]),
      videoTrack('hud', [element('h1', 'score', 0, 20_000, reads(0))]),
    ],
  });

describe('framePlanAt: a subframe of a frame', () => {
  it('reads the media clock at its own time', () => {
    const clip = element('m1', 'video', 1000, 5000, { media: { inPoint: 500, speed: 1 } });
    const media = input(timeline({ video: [videoTrack('m', [clip])] }));
    expect(ofKind(framePlanAt(media, 1700, 1000).layers, 'element')[0]!.clock).toBe(1200);
    clip.transform.opacity = ramp([
      [0, 0],
      [1000, 1],
    ]);
    expect(ofKind(framePlanAt(media, 1250, 1000).layers, 'element')[0]!.placement.opacity).toBe(
      0.25,
    );
  });
});

describe('framePlanAt: media elements', () => {
  const media = (type: ElementClipType) =>
    input(
      timeline({
        video: [
          videoTrack('m', [element('m1', type, 1000, 5000, { media: { inPoint: 500, speed: 1 } })]),
        ],
      }),
    );

  it('gives pictures and videos the file time inPoint + (t − start)', () => {
    for (const type of ['image', 'video'] as const) {
      expect(ofKind(layersAt(media(type), 1700), 'element')[0]!.clock, type).toBe(1200);
    }
    expect(ofKind(layersAt(media('video'), 1000), 'element')[0]!.clock).toBe(500);
  });

  it('plays the file at the clip speed: inPoint + (t − start) × speed', () => {
    const fast = input(
      timeline({
        video: [
          videoTrack('m', [
            element('m1', 'video', 1000, 5000, { media: { inPoint: 500, speed: 2 } }),
          ]),
        ],
      }),
    );
    expect(ofKind(layersAt(fast, 1700), 'element')[0]!.clock).toBe(1900);
    expect(ofKind(layersAt(fast, 1000), 'element')[0]!.clock).toBe(500);
    expect(ofKind(layersAt(fast, 5000), 'element')[0]!.clock).toBe(8500);
  });

  /** The clock at `at` of the element a time line of `clips` shows there, its play at `clockRate`. */
  const clockAt = (clips: ReturnType<typeof element>[], at: number, clockRate = 1): number =>
    ofKind(
      layersAt(input(timeline({ video: [videoTrack('m', clips)], clockRate })), at),
      'element',
    )[0]!.clock;

  it('gives other types the time of their clip, from 0 where it starts', () => {
    for (const type of ['text', 'score', 'leaderboard'] as const) {
      const clip = element('m1', type, 1000, 5000);
      expect(clockAt([clip], 1000), type).toBe(0);
      expect(clockAt([clip], 1700), type).toBe(700);
    }
  });

  it('goes on over a cut of the clip, and starts at 0 in one made longer to the left', () => {
    const cut = [
      element('m1', 'playerInfo', 1000, 700),
      element('m2', 'playerInfo', 1700, 4300, { media: { inPoint: 700, speed: 1 } }),
    ];
    expect([1699, 1700, 1701].map((at) => clockAt(cut, at))).toEqual([699, 700, 701]);
    const longer = element('m1', 'playerInfo', 500, 5500, { media: { inPoint: -500, speed: 1 } });
    expect(clockAt([longer], 500)).toBe(0);
  });

  it('runs at the speed of the video whatever the play’s', () => {
    const clip = element('m1', 'playerInfo', 1000, 5000, reads(3000));
    expect(clockAt([clip], 1700, 1.5)).toBe(700);
  });

  it('marks a missing file with its name and still gives the clock', () => {
    const offline = new Map([[CLIP_FILE.sha256, 'holiday.mp4']]);
    const layer = ofKind(layersAt({ ...media('video'), offline }, 1700), 'element')[0]!;
    expect(layer.offline).toEqual({ fileName: 'holiday.mp4' });
    expect(layer.clock).toBe(1200);
    const other = new Map([['b'.repeat(64), 'other.mp4']]);
    expect(
      ofKind(layersAt({ ...media('video'), offline: other }, 1700), 'element')[0]!.offline,
    ).toBeNull();
    expect(ofKind(layersAt({ ...media('text'), offline }, 1700), 'element')[0]!.offline).toBeNull();
  });

  it('evaluates keyframes at the clip time', () => {
    const base = media('image');
    const clip = base.timeline.video[0]!.clips[0]!;
    clip.transform.opacity = {
      value: 0,
      keys: [
        { id: 'k0', at: 0, value: 0, curve: [0, 0, 1, 1] },
        { id: 'k1', at: 1000, value: 1, curve: [0, 0, 1, 1] },
      ],
    };
    expect(ofKind(layersAt(base, 1250), 'element')[0]!.placement.opacity).toBe(0.25);
    // Before the first key and after the last: held.
    expect(ofKind(layersAt(base, 1000), 'element')[0]!.placement.opacity).toBe(0);
    expect(ofKind(layersAt(base, 3000), 'element')[0]!.placement.opacity).toBe(1);
  });
});
