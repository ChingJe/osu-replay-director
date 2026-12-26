import { describe, expect, it } from 'vitest';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { sceneSettleAt, sceneStyleTiming } from '../src/style-packs/scene-style-timing.ts';
import { SCENE_DEFAULTS, sceneClock } from '../src/style-packs/scene-timing.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';

/** The checked pack for scene `kind`. */
function pack(kind: (typeof SCENE_KINDS)[number], options = {}): { manifest: StylePackManifest } {
  const manifest = scenePackManifest(kind, options) as unknown as StylePackManifest;
  const result = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json']);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return { manifest };
}

describe('the made-up scene pack of the tests', () => {
  it('is a sound pack of each scene', () => {
    for (const kind of SCENE_KINDS) expect(pack(kind).manifest.type).toBe(kind);
  });
});

describe('sceneStyleTiming', () => {
  it('says what an installed pack says, with the defaults filled in', () => {
    const packs = [pack('playerCard', { natural: 5000, settle: 1500 })];
    expect(sceneStyleTiming('example:playerCard.plain', packs)).toEqual({
      natural: 5000,
      settle: 1500,
      in: SCENE_DEFAULTS.in,
      out: SCENE_DEFAULTS.out,
      fade: true,
      background: SCENE_DEFAULTS.background,
    });
    const background = { blur: 5, dim: 0.2, colour: '#102030' };
    expect(
      sceneStyleTiming('example:playerCard.plain', [pack('playerCard', { background })])!
        .background,
    ).toEqual(background);
  });

  it('says what a built-in pack says: every look of a card has the length of its kind', () => {
    const natural = { playerCard: 4500, beatmapCard: 4500, results: 7000 };
    for (const kind of SCENE_KINDS) {
      for (const look of LOOK_IDS) {
        const id = `builtin:${kind}.${look}`;
        const timing = sceneStyleTiming(id, [])!;
        expect(timing.natural, id).toBe(natural[kind]);
        // Every entrance is done within the style's natural length.
        expect(timing.settle, id).toBeLessThanOrEqual(timing.natural);
        expect(timing.settle, id).toBeGreaterThan(0);
        // A new card leaves by a movement of its own, so the program does not fade it.
        expect([timing.in, timing.fade], id).toEqual([0, false]);
      }
    }
  });

  it('is null for a style that is neither', () => {
    expect(sceneStyleTiming('builtin:results.poster', [])).toBeNull();
    expect(sceneStyleTiming('example:playerCard.plain', [])).toBeNull();
    // A pack that is not a scene's has no timing.
    const score = { manifest: { id: 'example:score.x', root: [] } } as unknown as {
      manifest: StylePackManifest;
    };
    expect(sceneStyleTiming('example:score.x', [score])).toBeNull();
  });
});

describe('sceneSettleAt', () => {
  const timing = { natural: 4000, settle: 1500 };

  it('is the style’s settle for a clip as long as its natural length or longer', () => {
    expect(sceneSettleAt(timing, 4000)).toBe(1500);
    expect(sceneSettleAt(timing, 10_000)).toBe(1500);
  });

  it('comes earlier in proportion in a shorter clip, where the style’s time runs faster', () => {
    expect(sceneSettleAt(timing, 2000)).toBe(750);
    expect(sceneSettleAt(timing, 1000)).toBe(375);
    // The clock agrees: at that moment of the clip the pack’s time is the settle.
    const rate = sceneClock({ ...timing, out: 400 }, 0, 2000).rate;
    expect(750 * rate).toBe(1500);
  });

  it('is 0 for a clip with no length', () => {
    expect(sceneSettleAt(timing, 0)).toBe(0);
    expect(sceneSettleAt(timing, -5)).toBe(0);
  });
});
