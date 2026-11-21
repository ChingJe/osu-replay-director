import { describe, expect, it } from 'vitest';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { sceneStyleTemplate } from '../src/scenes/scene-styles.ts';
import { sceneStyleTiming } from '../src/scenes/scene-style-timing.ts';
import { SCENE_DEFAULTS } from '../src/style-pack/scene-timing.ts';
import type { StylePackManifest } from '../src/style-pack/types.ts';
import { validateStylePack } from '../src/style-pack/validate.ts';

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
      background: SCENE_DEFAULTS.background,
    });
    const background = { blur: 5, dim: 0.2, colour: '#102030' };
    expect(
      sceneStyleTiming('example:playerCard.plain', [pack('playerCard', { background })])!
        .background,
    ).toEqual(background);
  });

  it('works out a built-in style from its template: its ideal length, the end of its last entrance, its card background', () => {
    for (const kind of SCENE_KINDS) {
      for (const id of [
        `builtin:${kind}.classic`,
        `builtin:${kind}.centred`,
        `builtin:${kind}.compact`,
      ]) {
        const template = sceneStyleTemplate(id);
        if (template === null) continue;
        const timing = sceneStyleTiming(id, [])!;
        expect(timing.natural, id).toBe(template.idealMs);
        expect(timing.settle, id).toBe(
          Math.min(
            template.idealMs,
            Math.max(...template.elements.map((e) => e.enter.delayMs + e.enter.durationMs)),
          ),
        );
        expect(timing.settle, id).toBeGreaterThan(0);
        expect([timing.in, timing.out]).toEqual([template.inMs, template.outMs]);
        expect(timing.background).toEqual(template.background);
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
