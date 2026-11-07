import { describe, expect, it } from 'vitest';
import type { ElementType } from '../src/styles/element-types.ts';
import type { AssetRef } from '../src/asset-refs.ts';
import type { Transition, VideoClip } from '../src/edit/edit-timeline.ts';
import { hudBlendAt } from '../src/edit/frame-plan.ts';
import { element, fail, gameplay, scene, timeline, videoTrack } from './edit-fixtures.ts';
import {
  FRAME,
  input,
  kinds,
  layersAt,
  ofKind,
  PICTURE,
  PLAY,
  planAt,
} from './edit-plan-fixtures.ts';

/** The eased progress, written out so that the tests do not share the plan's code. */
const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2);

const crossfade = (
  durationMs: number,
  align: 'card' | 'center' = 'card',
  fadeGameplaySound = false,
): Transition => ({ kind: 'crossfade', durationMs, align, fadeGameplaySound });
const fade = (durationMs: number, align: 'card' | 'center' = 'card'): Transition => ({
  kind: 'fade',
  durationMs,
  align,
  fadeGameplaySound: false,
});

/** A card of 5 s, then 10 s of the play from beatmap time 10 000, joined by `transition` at 5000 ms. */
function opening(transition: Transition, extra: VideoClip[][] = [], inPoint = 10_000) {
  return input(
    timeline({
      video: [
        videoTrack('main', [
          scene('card', 0, 5000, { scene: 'beatmapCard' }),
          gameplay('g', 5000, inPoint, inPoint + 10_000, { transitionIn: transition }),
        ]),
        ...extra.map((clips, index) => videoTrack(`over${index}`, clips)),
      ],
    }),
  );
}

/** The play from beatmap time 10 000 for 10 s, then the results card at 10 000 ms. */
function closing(transition: Transition) {
  return input(
    timeline({
      video: [
        videoTrack('main', [
          gameplay('g', 0, 10_000, 20_000),
          scene('end', 10_000, 5000, { scene: 'results', transitionIn: transition }),
        ]),
      ],
    }),
  );
}

describe('framePlanAt: a crossfade from a card into a play, on the card side', () => {
  // The window is [4200, 5000): all on the card.
  const value = opening(crossfade(800));

  it('draws the card alone, as it is, before the window', () => {
    const layers = layersAt(value, 4199);
    expect(kinds(layers)).toEqual(['scene']);
    expect(layers[0]).toMatchObject({ clipId: 'card', mix: 1, settle: null });
  });

  it('draws the play held at its first frame under the card, which fades out and settles', () => {
    const layers = layersAt(value, 4600);
    expect(kinds(layers)).toEqual(['play', 'scene']);
    expect(layers[0]).toMatchObject({ clipId: 'g', session: 'g', time: 10_000, mix: 1 });
    expect(layers[1]).toMatchObject({ clipId: 'card', mix: 0.5, settle: 0.5 });
    const at = (t: number) => ofKind(layersAt(value, t), 'scene')[0]!;
    expect(at(4200)).toMatchObject({ mix: 1, settle: 0 });
    expect(at(4400).mix).toBeCloseTo(1 - ease(0.25), 12);
    expect(at(4400).settle).toBeCloseTo(ease(0.25), 12);
    expect(at(4999).mix).toBeLessThan(0.001);
    expect(at(4999).settle).toBeGreaterThan(0.999);
  });

  it('holds the first frame for the whole window, whatever the time inside it', () => {
    for (const t of [4200, 4500, 4900, 4999]) {
      expect(ofKind(layersAt(value, t), 'play')[0]!.time).toBe(10_000);
    }
  });

  it('draws only the play from the cut on, playing', () => {
    expect(kinds(layersAt(value, 5000))).toEqual(['play']);
    expect(ofKind(layersAt(value, 5250), 'play')[0]).toMatchObject({ time: 10_250 });
  });

  it('leaves the card’s exit to the transition, and keeps its entrance', () => {
    for (const t of [100, 4199, 4600]) {
      expect(ofKind(layersAt(value, t), 'scene')[0]!.edges).toEqual({
        entrance: true,
        exit: false,
      });
    }
  });

  it('plays the card’s own exit when the join is a cut or there is none', () => {
    const cut = opening({ kind: 'cut' });
    const none = opening(null as never);
    for (const t of [100, 4600, 4999]) {
      expect(ofKind(layersAt(cut, t), 'scene')[0]!.edges).toEqual({ entrance: true, exit: true });
      expect(ofKind(layersAt(none, t), 'scene')[0]!.edges).toEqual({ entrance: true, exit: true });
    }
  });

  it('draws a cut exactly as no join at all, before and after the cut', () => {
    const cut = opening({ kind: 'cut' });
    const none = opening(null as never);
    for (const t of [0, 1000, 4199, 4600, 4999, 5000, 7000]) {
      expect(planAt(cut, t)).toStrictEqual(planAt(none, t));
    }
  });

  it('is a cut when the window is shortened under two frames', () => {
    const tiny = opening(crossfade(2 * FRAME - 1));
    expect(kinds(layersAt(tiny, 5000 - FRAME / 2))).toEqual(['scene']);
    expect(ofKind(layersAt(tiny, 5000 - FRAME / 2), 'scene')[0]).toMatchObject({
      mix: 1,
      settle: null,
      edges: { exit: true },
    });
  });
});

describe('framePlanAt: a crossfade from a card into a play, centred on the cut', () => {
  // The window is [4500, 5500): the play borrows the frames before its start.
  const value = opening(crossfade(1000, 'center'));

  it('plays the play on into its handle before the cut and mixes the card out over the whole window', () => {
    const layers = layersAt(value, 4750);
    expect(kinds(layers)).toEqual(['play', 'scene']);
    expect(layers[0]).toMatchObject({ time: 9750 });
    expect(layers[1]).toMatchObject({ mix: 1 - ease(0.25) });
    const late = layersAt(value, 5250);
    expect(kinds(late)).toEqual(['play', 'scene']);
    expect(late[0]).toMatchObject({ time: 10_250 });
    expect(late[1]).toMatchObject({ mix: 1 - ease(0.75) });
  });

  it('holds the card at its last moment past the cut', () => {
    const late = ofKind(layersAt(value, 5250), 'scene')[0]!;
    expect(late.sceneTime).toBe(5000);
    expect(late.sceneDuration).toBe(5000);
  });

  it('holds the first frame of the play when it has no handle', () => {
    const start = opening(crossfade(1000, 'center'), [], 0);
    expect(ofKind(layersAt(start, 4750), 'play')[0]!.time).toBe(0);
    expect(ofKind(layersAt(start, 5250), 'play')[0]!.time).toBe(250);
  });
});

describe('framePlanAt: a fade through black between a card and a play', () => {
  // The window is [4200, 5000): the card goes to black, then the play comes from black.
  const value = opening(fade(800));

  it('shows the card over the first half and the held play over the second, black over both', () => {
    const first = layersAt(value, 4400);
    expect(kinds(first)).toEqual(['scene', 'cover']);
    expect(first[0]).toMatchObject({ clipId: 'card', mix: 1, settle: null });
    expect(first[1]).toMatchObject({ cover: { kind: 'black', opacity: ease(0.5) } });
    const middle = layersAt(value, 4600);
    expect(kinds(middle)).toEqual(['play', 'cover']);
    expect(middle[0]).toMatchObject({ clipId: 'g', time: 10_000 });
    expect(middle[1]).toMatchObject({ cover: { kind: 'black', opacity: 1 } });
    const second = layersAt(value, 4800);
    expect(second[1]).toMatchObject({ cover: { kind: 'black', opacity: ease(0.5) } });
  });
});

describe('framePlanAt: a card joined after a play', () => {
  // The window is [10 000, 10 800): all on the card.
  const value = closing(crossfade(800));

  it('draws the play held at its last frame under the card, which fades in and unsettles', () => {
    const layers = layersAt(value, 10_400);
    expect(kinds(layers)).toEqual(['play', 'scene']);
    expect(layers[0]).toMatchObject({ clipId: 'g', time: 20_000 - FRAME });
    expect(layers[1]).toMatchObject({ clipId: 'end', mix: 0.5, settle: 0.5 });
    expect(layers[1]).toMatchObject({ edges: { entrance: false, exit: true } });
  });

  it('plays the play to its end, then the card alone after the window', () => {
    expect(kinds(layersAt(value, 9999))).toEqual(['play']);
    expect(kinds(layersAt(value, 10_800))).toEqual(['scene']);
    expect(ofKind(layersAt(value, 10_800), 'scene')[0]).toMatchObject({ mix: 1, settle: null });
  });

  it('starts the card’s own time at its start, not before', () => {
    expect(ofKind(layersAt(value, 10_000), 'scene')[0]!.sceneTime).toBe(0);
  });
});

describe('framePlanAt: a failure effect before a card', () => {
  const value = input(
    timeline({
      video: [
        videoTrack('main', [
          fail('fx', 0, 1500),
          scene('end', 1500, 4000, { scene: 'failCard', transitionIn: crossfade(800) }),
        ]),
      ],
    }),
  );

  it('draws the failure effect at the end of its progress under the card', () => {
    const layers = layersAt(value, 1900);
    expect(kinds(layers)).toEqual(['fail', 'scene']);
    expect(layers[0]).toMatchObject({ clipId: 'fx', progress: 1 });
    // The card fades in over the effect; with no play under it there is no background to settle into.
    expect(layers[1]).toMatchObject({ clipId: 'end', mix: ease(0.5), settle: null });
  });

  it('settles no background at any point of the window', () => {
    for (const t of [1500, 1900, 2200]) {
      expect(ofKind(layersAt(value, t), 'scene')[0]!.settle).toBeNull();
    }
  });
});

describe('framePlanAt: a card joined to another card', () => {
  // Centred, whatever the transition asks: the window is [2600, 3400).
  const value = input(
    timeline({
      video: [
        videoTrack('main', [
          scene('a', 0, 3000, { scene: 'playerCard' }),
          scene('b', 3000, 3000, { scene: 'beatmapCard', transitionIn: crossfade(800, 'center') }),
        ]),
      ],
    }),
  );

  it('draws the right card over the left one, each held at its edge, with no settling', () => {
    const layers = layersAt(value, 3000);
    expect(kinds(layers)).toEqual(['scene', 'scene']);
    expect(layers[0]).toMatchObject({ clipId: 'a', mix: 1, settle: null, sceneTime: 3000 });
    expect(layers[1]).toMatchObject({ clipId: 'b', mix: 0.5, settle: null, sceneTime: 0 });
    expect(ofKind(layersAt(value, 2700), 'scene')[0]).toMatchObject({
      clipId: 'a',
      sceneTime: 2700,
    });
    expect(ofKind(layersAt(value, 3300), 'scene')[1]).toMatchObject({
      clipId: 'b',
      sceneTime: 300,
    });
  });

  it('leaves the entrance of the right card and the exit of the left one to the transition', () => {
    expect(ofKind(layersAt(value, 3000), 'scene')[0]!.edges).toEqual({
      entrance: true,
      exit: false,
    });
    expect(ofKind(layersAt(value, 3000), 'scene')[1]!.edges).toEqual({
      entrance: false,
      exit: true,
    });
  });
});

const ELEMENTS = new Map<string, { type: ElementType; asset: AssetRef | null }>([
  ['hud-score', { type: 'score', asset: null }],
  ['pic', { type: 'image', asset: PICTURE }],
  ['title', { type: 'text', asset: null }],
]);

describe('framePlanAt: the elements of a card join', () => {
  it('draws the HUD that starts at the cut held at its first moment, fading in with the window', () => {
    const value = {
      ...opening(crossfade(800), [
        [element('hud', 'hud-score', 5000, 10_000, { follows: 'main' })],
        [element('picture', 'pic', 5000, 10_000, { follows: 'main' })],
      ]),
      elements: ELEMENTS,
    };
    expect(kinds(layersAt(value, 4199))).toEqual(['scene']);
    const layers = layersAt(value, 4600);
    expect(kinds(layers)).toEqual(['play', 'scene', 'element', 'element']);
    expect(layers[2]).toMatchObject({
      clipId: 'hud',
      data: { kind: 'live', play: 0, hud: { opacity: 0.5, carry: null } },
      card: null,
    });
    // Its file time stays at the clip’s start too.
    expect(layers[3]).toMatchObject({ clipId: 'picture', clock: 0 });
    const early = layersAt(value, 4300);
    expect((early[2] as { data: { hud: { opacity: number } } }).data.hud.opacity).toBeCloseTo(
      ease(0.125),
      12,
    );
  });

  it('reads the play held at its first frame for the HUD’s numbers', () => {
    const value = {
      ...opening(crossfade(800), [
        [element('hud', 'hud-score', 5000, 10_000, { follows: 'main' })],
      ]),
      elements: ELEMENTS,
    };
    const layers = layersAt(value, 4600);
    const data = (layers[2] as { data: { play: number } }).data;
    expect(layers[data.play]).toMatchObject({ kind: 'play', time: 10_000 });
  });

  it('draws the HUD that ends at the cut held at its last moment, fading out with the window', () => {
    const value = {
      ...input(
        timeline({
          video: [
            videoTrack('main', [
              gameplay('g', 0, 10_000, 20_000),
              scene('end', 10_000, 5000, { scene: 'results', transitionIn: crossfade(800) }),
            ]),
            videoTrack('over', [element('hud', 'hud-score', 0, 10_000, { follows: 'main' })]),
            videoTrack('pics', [element('picture', 'pic', 0, 10_000, { follows: 'main' })]),
          ],
        }),
      ),
      elements: ELEMENTS,
    };
    const layers = layersAt(value, 10_400);
    expect(kinds(layers)).toEqual(['play', 'scene', 'element', 'element']);
    expect(layers[2]).toMatchObject({
      clipId: 'hud',
      data: { kind: 'live', play: 0, hud: { opacity: 0.5, carry: null } },
    });
    expect(layers[3]).toMatchObject({ clipId: 'picture', clock: 10_000 - FRAME });
    expect(kinds(layersAt(value, 10_800))).toEqual(['scene']);
  });

  it('draws the elements of the card with the card’s mix, and its time held', () => {
    const value = {
      ...opening(crossfade(800), [[element('title', 'title', 0, 5000, { follows: 'main' })]]),
      elements: ELEMENTS,
    };
    const layers = layersAt(value, 4600);
    expect(layers[2]).toMatchObject({
      clipId: 'title',
      data: { kind: 'result' },
      card: { scene: 'beatmapCard', sceneTime: 4600, edges: { entrance: true, exit: false } },
    });
    expect((layers[2] as { placement: { opacity: number } }).placement.opacity).toBe(0.5);
    expect((layersAt(value, 4000)[1] as { placement: { opacity: number } }).placement.opacity).toBe(
      1,
    );
  });

  it('draws the card’s elements held at their last moment in a centred window, past the cut', () => {
    const value = {
      ...opening(crossfade(1000, 'center'), [
        [element('title', 'title', 0, 5000, { follows: 'main' })],
      ]),
      elements: ELEMENTS,
    };
    const layers = layersAt(value, 5250);
    expect(layers[2]).toMatchObject({
      clipId: 'title',
      data: { kind: 'result' },
      card: { sceneTime: 5000 },
    });
    expect((layers[2] as { placement: { opacity: number } }).placement.opacity).toBeCloseTo(
      1 - ease(0.75),
      12,
    );
  });

  it('switches an element across the cut from the card to the play', () => {
    const value = {
      ...opening(crossfade(1000, 'center'), [
        [element('logo', 'title', 0, 15_000, { follows: 'main' })],
      ]),
      elements: ELEMENTS,
    };
    expect(layersAt(value, 4750)[2]).toMatchObject({ data: { kind: 'result' } });
    expect(layersAt(value, 5250)[2]).toMatchObject({ data: { kind: 'live' } });
  });

  it('hides the elements of the side a fade is not showing', () => {
    const value = {
      ...opening(fade(800), [
        [element('hud', 'hud-score', 5000, 10_000, { follows: 'main' })],
        [element('title', 'title', 0, 5000, { follows: 'main' })],
      ]),
      elements: ELEMENTS,
    };
    // First half: the card and its elements; second half: the play and the HUD.
    expect(layersAt(value, 4400).map((layer) => (layer as { clipId?: string }).clipId)).toEqual([
      'card',
      undefined,
      'title',
    ]);
    expect(layersAt(value, 4700).map((layer) => (layer as { clipId?: string }).clipId)).toEqual([
      'g',
      undefined,
      'hud',
    ]);
  });
});

describe('hudBlendAt: a card join', () => {
  const value = opening(crossfade(800)).timeline;
  const at = { facts: PLAY, frameMs: FRAME };
  const blend = (t: number) => hudBlendAt(value, 0, t, at);

  it('is off with the card, rises with the window and is whole once the play has begun', () => {
    expect(blend(4000)).toEqual({ opacity: 0, carry: null });
    expect(blend(4200)).toEqual({ opacity: 0, carry: null });
    expect(blend(4600)).toEqual({ opacity: 0.5, carry: null });
    expect(blend(5000)).toEqual({ opacity: 1, carry: null });
    expect(blend(5200)).toEqual({ opacity: 1, carry: null });
  });

  it('falls with the window into a card after the play', () => {
    const after = closing(crossfade(800)).timeline;
    const blendAfter = (t: number) => hudBlendAt(after, 0, t, at);
    expect(blendAfter(9999)).toEqual({ opacity: 1, carry: null });
    expect(blendAfter(10_400)).toEqual({ opacity: 0.5, carry: null });
    expect(blendAfter(10_800)).toEqual({ opacity: 0, carry: null });
  });
});
