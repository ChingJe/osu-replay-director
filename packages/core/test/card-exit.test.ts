import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { scenePlayData } from '../src/style-packs/run/scene-play.ts';
import { sceneClock, sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import type { SceneTiming, StylePackManifest } from '../src/style-packs/types.ts';
import { frameOf, packWith } from './style-pack-run-fixtures.ts';

const FRAME_MS = 1000 / 60;

type ScenePack = StylePackManifest & { readonly scene: SceneTiming };

/** What a card that leaves by its fade reads as `var(--exit)`. */
const FADE: ReadonlyMap<string, string> = new Map([['exit', 'fade']]);

/** How far the only node of `pack` is moved sideways at `time` ms into a clip `length` ms long. */
function movedAt(pack: ScenePack, time: number, length: number): number {
  const clock = sceneClock(sceneTimingOf(pack, FADE), time, length);
  const [node] = frameOf(pack, {
    params: Object.fromEntries(FADE),
    time: clock.time,
    play: scenePlayData(clock),
    values: { 'scene.time': clock.time, 'scene.length': clock.length },
  });
  return node!.translate?.[0] ?? 0;
}

/** The card as a whole: its outer group, which is what leaves, without what is in it. */
function outer(manifest: StylePackManifest): ScenePack {
  const [root] = manifest.root;
  return { ...manifest, root: [{ ...root!, children: [] }] } as unknown as ScenePack;
}

/** The moves of `pack` over the frames of the exit, the last just before the end of the clip. */
function exitOf(pack: ScenePack, length: number): number[] {
  const { out } = sceneTimingOf(pack, FADE);
  const frames = Math.floor(out / FRAME_MS);
  return Array.from({ length: frames }, (_, i) =>
    movedAt(pack, length - (frames - i) * FRAME_MS + FRAME_MS / 2, length),
  );
}

describe('a card on its way out by the fade', () => {
  it('is checked for every kind of card, in the shapes it has', () => {
    const kinds = new Set(CARD_MANIFESTS.map((m) => `${m.type} ${m.orientation ?? 'horizontal'}`));
    expect([...kinds].sort()).toEqual([
      'beatmapCard horizontal',
      'beatmapCard vertical',
      'playerCard horizontal',
      'results horizontal',
      'results vertical',
    ]);
  });

  const inPlace = ({ type, orientation }: StylePackManifest): boolean =>
    type === 'beatmapCard' && orientation === 'vertical';

  for (const manifest of CARD_MANIFESTS.filter(inPlace)) {
    it(`${manifest.id} does not move as it fades, however short its clip`, () => {
      const card = outer(manifest);
      expect(sceneTimingOf(card, FADE).out).toBe(400);
      for (const length of [1000, 2000, card.scene.natural]) {
        expect(exitOf(card, length)).toEqual(Array.from({ length: 24 }, () => 0));
      }
    });
  }

  for (const manifest of CARD_MANIFESTS.filter((each) => !inPlace(each))) {
    it(`${manifest.id} slides left until it is gone, however short its clip`, () => {
      const card = outer(manifest);
      const { natural } = card.scene;
      const atNatural = exitOf(card, natural);
      for (const length of [1000, 2000, 3000, natural, natural + 2000]) {
        const { out } = sceneTimingOf(card, FADE);
        expect(movedAt(card, length - out - 1, length)).toBe(0);
        const moves = exitOf(card, length);
        expect(moves).toHaveLength(24);
        for (const [i, x] of moves.entries()) {
          expect(x, `frame ${i} of ${length} ms`).toBeLessThan(moves[i - 1] ?? 0);
          // The same way out as at the natural length, up to rounding.
          expect(x).toBeCloseTo(atNatural[i]!, 6);
        }
        expect(moves.at(-1)).toBeCloseTo(-60, 2);
      }
    });
  }

  it('is the same for an installed style, with an animation or with since()', () => {
    const pack = packWith(
      {
        id: 'test:results.leaves',
        box: { width: 1920, height: 1080, resize: 'scale' },
        place: { x: 0, y: 0 },
        scene: { natural: 4000, out: 200 },
        keyframes: { leave: { '100%': { translate: [100, 0] } } },
        root: [
          {
            type: 'rect',
            x: 'since(scene.exit) ?? -1',
            y: 0,
            width: 10,
            height: 10,
            fill: '#ffffff',
            animations: [{ keyframes: 'leave', on: 'scene.exit', duration: 200, easing: 'linear' }],
          },
        ],
      },
      'results',
    ) as ScenePack;
    for (const length of [1000, 4000, 9000]) {
      const at = length - 50;
      const clock = sceneClock(sceneTimingOf(pack), at, length);
      const [node] = frameOf(pack, { time: clock.time, play: scenePlayData(clock) });
      expect(node!.x).toBeCloseTo(150, 6);
      expect(node!.translate![0]).toBeCloseTo(75, 6);
    }
  });
});
