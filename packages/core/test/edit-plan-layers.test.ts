import { describe, expect, it } from 'vitest';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import type { Layer } from '../src/edit/frame-plan.ts';
import {
  element,
  facts,
  fail,
  gameplay,
  playAudio,
  scene,
  song,
  timeline,
  transform,
  videoGroup,
  videoTrack,
  audioTrack,
} from './edit-fixtures.ts';
import { FRAME, input, kinds, layersAt, ofKind, planAt, RECT } from './edit-plan-fixtures.ts';

describe('framePlanAt: one track', () => {
  const value = input(
    timeline({
      video: [
        videoTrack('main', [
          scene('card', 0, 3000, { scene: 'beatmapCard', inPoint: 500 }),
          gameplay('g', 3000, 1000, 11_000),
          fail('fx', 13_000, 1500),
        ]),
      ],
    }),
  );

  it('draws a card at its time into the card, which includes the time skipped on entering', () => {
    const [layer] = layersAt(value, 1000);
    expect(layer).toMatchObject({
      kind: 'scene',
      clipId: 'card',
      track: 0,
      scene: 'beatmapCard',
      sceneTime: 1500,
      sceneDuration: 3500,
    });
  });

  it('draws a play at inPoint + (t − start) · rate', () => {
    expect(ofKind(layersAt(value, 3000), 'play')[0]).toMatchObject({
      clipId: 'g',
      session: 'g',
      track: 0,
      time: 1000,
      mix: 1,
      ghost: null,
    });
    expect(ofKind(layersAt(value, 5500), 'play')[0]!.time).toBe(3500);
    // The first frame at or after the end is the next clip's.
    expect(kinds(layersAt(value, 12_999))).toEqual(['play']);
    expect(kinds(layersAt(value, 13_000))).toEqual(['fail']);
  });

  it('plays at the clock rate: 1.5 beatmap ms per video ms', () => {
    const fast = input(
      timeline({ clockRate: 1.5, video: [videoTrack('main', [gameplay('g', 0, 3000, 9000)])] }),
      { facts: facts({ start: 0, end: 100_000, clockRate: 1.5 }) },
    );
    expect(ofKind(layersAt(fast, 1000), 'play')[0]!.time).toBe(4500);
    // 6000 beatmap ms at 1.5 are 4000 video ms.
    expect(kinds(layersAt(fast, 3999))).toEqual(['play']);
    expect(layersAt(fast, 4000)).toEqual([]);
  });

  it('holds the play at the edges of its extent', () => {
    const edges = input(timeline({ video: [videoTrack('main', [gameplay('g', 0, 100, 5000)])] }), {
      facts: facts({ start: 400, end: 4000 }),
    });
    expect(ofKind(layersAt(edges, 0), 'play')[0]!.time).toBe(400);
    expect(ofKind(layersAt(edges, 4000), 'play')[0]!.time).toBe(4000);
    expect(ofKind(layersAt(edges, 4800), 'play')[0]!.time).toBe(4000);
    const failing = input(
      timeline({ video: [videoTrack('main', [gameplay('g', 0, 100, 5000)])] }),
      { facts: facts({ start: 0, end: 10_000, failTime: 3000 }) },
    );
    expect(ofKind(layersAt(failing, 4000), 'play')[0]!.time).toBe(3000);
  });

  it('draws a failure effect at its progress', () => {
    expect(layersAt(value, 13_750)[0]).toMatchObject({
      kind: 'fail',
      clipId: 'fx',
      style: 'freeze',
      progress: 0.5,
    });
  });

  it('draws nothing where the track is empty: the frame is black', () => {
    expect(layersAt(value, 14_500)).toEqual([]);
    expect(planAt(value, 50_000).layers).toEqual([]);
  });

  it('is as long as the last enabled clip of an enabled track ends, audio included', () => {
    expect(planAt(value, 0).durationMs).toBe(14_500);
    const longer = input(
      timeline({
        video: [videoTrack('main', [gameplay('g', 0, 0, 5000)])],
        audio: [audioTrack('a', [playAudio('ga', 20_000, 0, 5000)])],
      }),
    );
    expect(planAt(longer, 0).durationMs).toBe(25_000);
    const disabled = input(
      timeline({ video: [videoTrack('main', [gameplay('g', 0, 0, 5000, { disabled: true })])] }),
    );
    expect(planAt(disabled, 0).durationMs).toBe(0);
    const card = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('g', 0, 0, 10_000),
            { ...gameplay('r', 10_000, 0, 10_000), disabled: true },
          ]),
        ],
      }),
    );
    expect(planAt(card, 0).durationMs).toBe(10_000);
    const off = input(
      timeline({
        video: [
          videoTrack('main', [gameplay('g', 0, 0, 5000)]),
          { ...videoTrack('off', [gameplay('h', 20_000, 0, 5000)]), disabled: true },
        ],
      }),
    );
    expect(planAt(off, 0).durationMs).toBe(5000);
    expect(planAt(input(timeline()), 0)).toEqual({ layers: [], fadeToBlack: 0, durationMs: 0 });
  });

  it('treats a disabled clip as empty time', () => {
    const off = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 5000),
            gameplay('b', 5000, 0, 5000, { disabled: true }),
          ]),
        ],
      }),
    );
    expect(kinds(layersAt(off, 4000))).toEqual(['play']);
    expect(layersAt(off, 6000)).toEqual([]);
  });

  it('gives every layer the clip placement at the clip time', () => {
    const moving = gameplay('g', 1000, 0, 5000, {
      transform: {
        ...transform(RECT),
        position: {
          value: [0, 0],
          keys: [
            { id: 'p0', at: 0, value: [0, 0], curve: [0, 0, 1, 1] },
            { id: 'p1', at: 1000, value: [100, 50], curve: [0, 0, 1, 1] },
          ],
        },
        scale: { value: 2, keys: [] },
        rotation: { value: 30, keys: [] },
        opacity: { value: 0.5, keys: [] },
        crop: { value: [0.1, 0, 0.2, 0], keys: [] },
      },
    });
    const layer = ofKind(
      layersAt(input(timeline({ video: [videoTrack('main', [moving])] })), 1500),
      'play',
    )[0]!;
    expect(layer.placement).toEqual({
      rect: RECT,
      position: [50, 25],
      scale: 2,
      rotation: 30,
      opacity: 0.5,
      crop: [0.1, 0, 0.2, 0],
      group: null,
    });
  });
});

describe('framePlanAt: tracks that do not draw', () => {
  const clips = () => [gameplay('g', 0, 0, 5000)];

  it('leaves out disabled tracks and tracks of a disabled group, in the preview and the export', () => {
    for (const preview of [false, true]) {
      const off = input(
        timeline({
          groups: [videoGroup('grp', { disabled: true })],
          video: [
            videoTrack('a', clips(), { disabled: true }),
            videoTrack('b', [gameplay('h', 0, 0, 5000)], { group: 'grp' }),
            videoTrack('c', [gameplay('k', 0, 0, 5000)]),
          ],
        }),
        { preview },
      );
      expect(layersAt(off, 1000).map((layer) => layer.track)).toEqual([2]);
    }
  });

  it('leaves out hidden tracks and groups in the preview only', () => {
    const hidden = timeline({
      groups: [videoGroup('grp', { hidden: true })],
      video: [
        videoTrack('a', clips(), { hidden: true }),
        videoTrack('b', [gameplay('h', 0, 0, 5000)], { group: 'grp' }),
        videoTrack('c', [gameplay('k', 0, 0, 5000)]),
      ],
    });
    expect(layersAt(input(hidden, { preview: true }), 1000).map((layer) => layer.track)).toEqual([
      2,
    ]);
    expect(layersAt(input(hidden, { preview: false }), 1000).map((layer) => layer.track)).toEqual([
      0, 1, 2,
    ]);
  });

  it("keeps a layer's track as its index in `video`, not its place in the draw order", () => {
    const order = input(
      timeline({
        video: [
          videoTrack('a', [gameplay('g0', 0, 0, 5000)], { priority: 5 }),
          videoTrack('b', [gameplay('g1', 0, 0, 5000)]),
        ],
      }),
    );
    expect(layersAt(order, 100).map((layer) => layer.track)).toEqual([1, 0]);
  });
});

describe('framePlanAt: determinism', () => {
  it('gives the same plan twice and leaves the time line alone', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000),
            gameplay('b', 10_000, 20_000, 30_000, {
              transitionIn: {
                kind: 'crossfade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
          ]),
        ],
      }),
    );
    const before = structuredClone(value.timeline);
    const first = framePlanAt(value, 10_100, 10_100);
    expect(framePlanAt(value, 10_100, 10_100)).toStrictEqual(first);
    expect(value.timeline).toEqual(before);
  });

  it('works with a song the plan ignores', () => {
    const value = input(
      timeline({
        video: [videoTrack('main', [gameplay('g', 0, 0, 5000)])],
        audio: [audioTrack('a', [song('s', 0, 0, 5000)])],
      }),
    );
    expect(kinds(layersAt(value, 100))).toEqual(['play']);
  });

  it('does not use its argument as scratch: layers do not share placement arrays with the time line', () => {
    const clip = gameplay('g', 0, 0, 5000);
    const value = input(timeline({ video: [videoTrack('main', [clip])] }));
    const layer = ofKind(layersAt(value, 100), 'play')[0]!;
    layer.placement.position[0] = 99;
    layer.placement.crop[0] = 0.5;
    expect(clip.transform.position.value).toEqual([0, 0]);
    expect(clip.transform.crop.value).toEqual([0, 0, 0, 0]);
  });
});

describe('framePlanAt: the frame time picks the clips', () => {
  it('treats clips that touch within rounding as touching: no black frame between them', () => {
    // a ends 5e-7 ms before b starts (the tolerance of a touching pair is 1e-6).
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 999.9999995),
            gameplay('b', 1000, 5000, 9000, { transitionIn: { kind: 'cut' } }),
          ]),
        ],
      }),
    );
    expect(ofKind(layersAt(value, 999.99999975), 'play')[0]).toMatchObject({ clipId: 'a' });
    expect(ofKind(layersAt(value, 1000), 'play')[0]).toMatchObject({ clipId: 'b' });
  });

  it('draws a subframe past a cut with the clip of its frame, reading beyond that clip', () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 1000),
            gameplay('b', 1000, 5000, 9000, { transitionIn: { kind: 'cut' } }),
          ]),
        ],
      }),
    );
    // The frame starts in b; its first subframe is 2 ms before the cut.
    const [early] = framePlanAt(value, 998, 1000).layers;
    expect(early).toMatchObject({ kind: 'play', clipId: 'b', time: 4998 });
    // The frame is a's, and its last subframe is after the cut.
    const [late] = framePlanAt(value, 1002, 990).layers;
    expect(late).toMatchObject({ kind: 'play', clipId: 'a', time: 1002 });
  });

  it('does not straddle a cut with 30, 60, 120 and 240 fps frames and eight subframes each', () => {
    // The cut is at 1000.5 ms, off every frame grid.
    const value = (frameMs: number) =>
      input(
        timeline({
          video: [
            videoTrack('main', [
              gameplay('a', 0, 0, 1000.5),
              gameplay('b', 1000.5, 5000, 9000, { transitionIn: { kind: 'cut' } }),
            ]),
          ],
        }),
        { frameMs },
      );
    for (const fps of [30, 60, 120, 240]) {
      const frameMs = 1000 / fps;
      const planInput = value(frameMs);
      for (let frame = 0; frame * frameMs < 1100; frame++) {
        const frameTime = frame * frameMs;
        const ids = new Set<string>();
        for (let sub = 0; sub < 8; sub++) {
          const time = frameTime + (sub / 8) * frameMs;
          for (const layer of framePlanAt(planInput, time, frameTime).layers) {
            if (layer.kind === 'play') ids.add(layer.clipId);
          }
        }
        expect(ids.size, `${fps} fps, frame ${frame}`).toBe(1);
        expect([...ids][0]).toBe(frameTime < 1000.5 ? 'a' : 'b');
      }
    }
  });

  it("keeps the layer count of a window across the frame's subframes", () => {
    const value = input(
      timeline({
        video: [
          videoTrack('main', [
            gameplay('a', 0, 0, 10_000),
            gameplay('b', 10_000, 20_000, 30_000, {
              transitionIn: {
                kind: 'fade',
                durationMs: 1000,
                align: 'center',
                fadeGameplaySound: false,
              },
            }),
          ]),
        ],
      }),
    );
    // A frame whose first subframe is before the window starts still draws the window, held at u = 0.
    const plan = framePlanAt(value, 9500 - 3, 9500);
    expect(kinds(plan.layers)).toEqual(['play', 'cover']);
    expect(plan.layers[1]).toMatchObject({ cover: { kind: 'black', opacity: 0 } });
    // And the window's end, held at u = 1.
    const end = framePlanAt(value, 10_500 + 3, 10_500 - FRAME);
    expect(kinds(end.layers)).toEqual(['play', 'cover']);
    expect(end.layers[1]).toMatchObject({ cover: { kind: 'black', opacity: 0 } });
  });
});

describe('framePlanAt: sharing nothing with the input', () => {
  it("copies the clip's box, and gives a cover a placement of its own", () => {
    const rect = { ...RECT };
    const clip = gameplay('b', 10_000, 0, 10_000, {
      transitionIn: { kind: 'fade', durationMs: 1000, align: 'center', fadeGameplaySound: false },
      transform: transform(rect),
    });
    const value = input(
      timeline({
        video: [videoTrack('main', [gameplay('a', 0, 0, 10_000), clip])],
      }),
    );
    const [play, cover] = framePlanAt(value, 10_100, 10_100).layers as [
      Extract<Layer, { kind: 'play' }>,
      Extract<Layer, { kind: 'cover' }>,
    ];
    expect(play.placement.rect).toEqual(RECT);
    expect(play.placement.rect).not.toBe(rect);
    expect(cover.placement).toEqual(play.placement);
    expect(cover.placement).not.toBe(play.placement);
    play.placement.rect!.width = 1;
    play.placement.position[0] = 9;
    cover.placement.rect!.x = 5;
    expect(rect).toEqual(RECT);
    expect(clip.transform.position.value).toEqual([0, 0]);
    expect(cover.placement.rect!.width).toBe(RECT.width);
    expect(cover.placement.position[0]).toBe(0);
  });
});

describe('framePlanAt: an element without a play', () => {
  it('reads the result when nothing plays and does not follow', () => {
    const value = input(
      timeline({ video: [videoTrack('text', [element('t1', 'custom-text', 0, 1000)])] }),
      { elements: new Map([['custom-text', { type: 'text', asset: null }]]) },
    );
    expect(layersAt(value, 100)[0]).toMatchObject({
      kind: 'element',
      data: { kind: 'result' },
      card: null,
    });
  });

  it('refuses an element the caller did not describe', () => {
    const value = input(timeline({ video: [videoTrack('t', [element('t1', 'nope', 0, 1000)])] }));
    expect(() => planAt(value, 100)).toThrow(RangeError);
  });
});
