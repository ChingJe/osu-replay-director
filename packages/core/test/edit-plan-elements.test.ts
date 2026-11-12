import { describe, expect, it } from 'vitest';
import type { ElementType } from '../src/styles/element-types.ts';
import type { AssetRef } from '../src/asset-refs.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import { element, fail, gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';
import { input, kinds, layersAt, ofKind, PICTURE, PLAY, ramp } from './edit-plan-fixtures.ts';

const ELEMENTS = new Map<string, { type: ElementType; asset: AssetRef | null }>([
  ['hud-score', { type: 'score', asset: null }],
  ['free-text', { type: 'text', asset: null }],
]);

/** Main: a card, a play, a failure effect; a HUD element that follows it; a text that follows nothing. */
function withHud(extra: Partial<EditTimeline> = {}) {
  return input(
    timeline({
      video: [
        videoTrack('main', [
          scene('card', 0, 3000, { scene: 'playerCard', inPoint: 200 }),
          gameplay('g', 3000, 0, 10_000),
          fail('fx', 13_000, 1500),
        ]),
        videoTrack('hud', [element('h1', 'hud-score', 0, 20_000, { follows: 'main' })]),
        videoTrack('free', [element('f1', 'free-text', 0, 20_000)]),
      ],
      ...extra,
    }),
    { elements: ELEMENTS },
  );
}

describe('framePlanAt: elements that follow a track', () => {
  const value = withHud();

  it('reads the result while the track shows a card', () => {
    const layers = layersAt(value, 1000);
    expect(kinds(layers)).toEqual(['scene', 'element', 'element']);
    expect(layers[1]).toMatchObject({
      clipId: 'h1',
      track: 1,
      data: { kind: 'result' },
    });
    expect(layers[2]).toMatchObject({ clipId: 'f1', data: { kind: 'result' } });
  });

  it('reads the play of the track it follows, by the index of its layer', () => {
    const layers = layersAt(value, 5000);
    expect(kinds(layers)).toEqual(['play', 'element', 'element']);
    expect(layers[1]).toMatchObject({
      clipId: 'h1',
      data: { kind: 'live', play: 0 },
    });
  });

  it('is not drawn while the track shows a failure effect, nothing, or is not drawn', () => {
    expect(kinds(layersAt(value, 13_500))).toEqual(['fail', 'element']);
    expect(layersAt(value, 13_500)[1]).toMatchObject({ clipId: 'f1' });
    expect(kinds(layersAt(value, 16_000))).toEqual(['element']);
    expect(layersAt(value, 16_000)[0]).toMatchObject({ clipId: 'f1' });
    const off = withHud();
    off.timeline.video[0]!.disabled = true;
    expect(layersAt(off, 5000).map((layer) => layer.kind === 'element' && layer.clipId)).toEqual([
      'f1',
    ]);
    const hidden = withHud();
    hidden.timeline.video[0]!.hidden = true;
    expect(layersAt({ ...hidden, preview: true }, 5000).map((layer) => layer.track)).toEqual([2]);
    expect(layersAt({ ...hidden, preview: false }, 5000).map((layer) => layer.track)).toEqual([
      0, 1, 2,
    ]);
  });

  it('is not drawn when the clip it follows is disabled', () => {
    const off = withHud();
    off.timeline.video[0]!.clips[1]!.disabled = true;
    expect(layersAt(off, 5000).map((layer) => layer.track)).toEqual([2]);
  });
});

describe('framePlanAt: elements that follow nothing', () => {
  it('read the front-most play of the frame', () => {
    const value = withHud();
    expect(layersAt(value, 5000)[2]).toMatchObject({
      clipId: 'f1',
      data: { kind: 'live', play: 0 },
    });
  });

  it('read the play of the track drawn last, whatever its position', () => {
    const tracks = (priority: number | null) => {
      const value = input(
        timeline({
          video: [
            videoTrack('p0', [gameplay('x', 0, 0, 20_000)]),
            videoTrack('p1', [gameplay('a', 0, 0, 10_000), gameplay('b', 10_000, 20_000, 30_000)], {
              priority,
            }),
            videoTrack('free', [element('f1', 'free-text', 0, 20_000)]),
          ],
        }),
        { elements: ELEMENTS, facts: PLAY },
      );
      return layersAt(value, 10_000);
    };
    // No priority: p0, p1, free: the free element reads p1's play, layer 1.
    const plain = tracks(null);
    expect(kinds(plain)).toEqual(['play', 'play', 'element']);
    expect(plain[2]).toMatchObject({ data: { kind: 'live', play: 1 } });
    // p1 drawn behind everything: p1's play comes first, then p0's, which the free element reads.
    const behind = tracks(-1);
    expect(
      behind.map((layer) => (layer.kind === 'play' ? `play${layer.track}` : layer.kind)),
    ).toEqual(['play1', 'play0', 'element']);
    expect(behind[2]).toMatchObject({ data: { kind: 'live', play: 1 } });
  });

  it('read the result when no play is drawn', () => {
    const value = input(
      timeline({ video: [videoTrack('free', [element('f1', 'free-text', 0, 1000)])] }),
      {
        elements: ELEMENTS,
      },
    );
    expect(layersAt(value, 100)[0]).toMatchObject({ data: { kind: 'result' } });
  });
});

describe('framePlanAt: elements across a cut', () => {
  it('reads a before the cut and b from it on', () => {
    const value = across();
    const before = ofKind(layersAt(value, 9800), 'element')[0]!;
    expect(before.data).toMatchObject({ kind: 'live', play: 0 });
    const after = ofKind(layersAt(value, 10_000), 'element')[0]!;
    expect(after.data).toMatchObject({ kind: 'live', play: 0 });
    expect(kinds(layersAt(value, 9800))).toEqual(['play', 'element']);
    expect(kinds(layersAt(value, 10_000))).toEqual(['play', 'element']);
    expect(ofKind(layersAt(value, 9800), 'play')[0]).toMatchObject({ clipId: 'a' });
    expect(ofKind(layersAt(value, 10_000), 'play')[0]).toMatchObject({ clipId: 'b' });
  });
});

/** a, b (touching) on Main and a HUD element that follows it. */
const across = () =>
  withHud({
    video: [
      videoTrack('main', [gameplay('a', 0, 0, 10_000), gameplay('b', 10_000, 20_000, 30_000)]),
      videoTrack('hud', [element('h1', 'hud-score', 0, 20_000, { follows: 'main' })]),
    ],
  });

describe('framePlanAt: a subframe of a frame', () => {
  it('reads the media clock at its own time', () => {
    const clip = element('m1', 'media', 1000, 5000, { media: { inPoint: 500 } });
    const media = input(timeline({ video: [videoTrack('m', [clip])] }), {
      elements: new Map([['media', { type: 'video' as const, asset: PICTURE }]]),
    });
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
  const media = (type: ElementType, asset: AssetRef | null) =>
    input(
      timeline({
        video: [videoTrack('m', [element('m1', 'media', 1000, 5000, { media: { inPoint: 500 } })])],
      }),
      { elements: new Map([['media', { type, asset }]]) },
    );

  it('gives pictures, videos and logos the file time inPoint + (t − start)', () => {
    for (const type of ['image', 'video', 'logo'] as const) {
      expect(ofKind(layersAt(media(type, PICTURE), 1700), 'element')[0]!.clock, type).toBe(1200);
    }
    expect(ofKind(layersAt(media('video', PICTURE), 1000), 'element')[0]!.clock).toBe(500);
  });

  it('gives other types no clock', () => {
    for (const type of ['text', 'score', 'leaderboard'] as const) {
      expect(ofKind(layersAt(media(type, null), 1700), 'element')[0]!.clock, type).toBeNull();
    }
  });

  it('marks a missing file with its name and still gives the clock', () => {
    const offline = new Map([[PICTURE.sha256, 'holiday.mp4']]);
    const layer = ofKind(layersAt({ ...media('video', PICTURE), offline }, 1700), 'element')[0]!;
    expect(layer.offline).toEqual({ fileName: 'holiday.mp4' });
    expect(layer.clock).toBe(1200);
    const other = new Map([['b'.repeat(64), 'other.mp4']]);
    expect(
      ofKind(layersAt({ ...media('video', PICTURE), offline: other }, 1700), 'element')[0]!.offline,
    ).toBeNull();
    expect(
      ofKind(layersAt({ ...media('text', null), offline }, 1700), 'element')[0]!.offline,
    ).toBeNull();
  });

  it('evaluates keyframes at the clip time', () => {
    const base = media('image', PICTURE);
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
