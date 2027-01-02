/**
 * The “Final result” tag of the results cards the application ships, and how their figures count
 * up when the play they show goes on.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { readsFinalTag } from '../src/styles/final-tag-reads.ts';
import { CHECKED_LOOKS, ONLINE, byId, cardFrame, placed } from './card-fixtures.ts';

const RESULTS = CHECKED_LOOKS.map(({ tokens, theme }) => {
  const id = `builtin:results.${tokens.id}`;
  return { id, theme, manifest: BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!.manifest };
});

const textOf = (nodes: readonly FrameNode[], id: string): string | undefined => {
  const node = byId(nodes, id)?.node;
  return node?.type === 'text' ? node.text : undefined;
};

describe.each(RESULTS)('$id', ({ id, manifest, theme }) => {
  const frame = (time: number, finalTag: boolean, data: SceneData = ONLINE): FrameNode[] =>
    cardFrame(manifest, data, {}, time, theme, undefined, null, [], { 'scene.finalTag': finalTag });

  it('has the tag over the score’s label when the clip shows it, and nothing of it otherwise', () => {
    const settled = manifest.scene!.natural;
    const [without, tagged] = [frame(settled, false), frame(settled, true)];
    expect(byId(without, 'final-tag')).toBeUndefined();
    expect(textOf(tagged, 'final-tag-text')).toMatch(/^final result$/i);
    const at = byId(tagged, 'final-tag-at')!;
    expect([at.x, at.y]).toEqual([1490, 272]);
    // The tag is all that is between the figures at the top and the score in that column.
    const texts = placed(tagged).filter(({ node }) => node.type === 'text');
    const between = texts.filter(({ x, y }) => x >= 1400 && y > 150 && y < 300);
    expect(between.map(({ node }) => node.id)).toEqual(['final-tag-text']);
    expect(byId(tagged, 'score-tag-text')!.y).toBeGreaterThan(300);
    // Nothing else of the card moves for it.
    const others = (nodes: readonly FrameNode[]) =>
      placed(nodes)
        .filter(({ node }) => node.type === 'text' && node.id !== 'final-tag-text')
        .map(({ node, x, y }) => [node.id, x, y]);
    expect(others(tagged)).toEqual(others(without));
    expect(
      readsFinalTag(BUILTIN_STYLES, {
        options: {},
        shape: 'horizontal',
        type: 'results',
        styleId: id,
      }),
    ).toBe(true);
  });

  it('counts a score up to the one of the moment, and from then on writes each as it is', () => {
    const withScore = (score: number): SceneData => ({
      ...ONLINE,
      play: { ...ONLINE.play, score },
    });
    const shown = (time: number, score: number): number =>
      Number(textOf(frame(time, false, withScore(score)), 'score')!.replaceAll(/\D/g, ''));
    // The count runs from 420 to 1620 ms while the score itself grows by 1000 every 60 ms.
    let before = 0;
    for (let time = 420; time <= 2400; time += 60) {
      const score = 500_000 + (time - 420) * (1000 / 60);
      const now = shown(time, Math.round(score));
      expect(now, `at ${time} ms`).toBeGreaterThanOrEqual(before);
      expect(now, `at ${time} ms`).toBeLessThanOrEqual(Math.round(score));
      if (time >= 1620) expect(now, `at ${time} ms`).toBe(Math.round(score));
      before = now;
    }
  });
});

describe.each([
  ['arc', 232, 284],
  ['block', 276, 328],
  ['hairline', 232, 284],
  ['arcade', 232, 282],
  ['riso', 232, 282],
  ['visor', 232, 282],
  ['facet', 220, 270],
] as const)('the results card of %s for vertical videos', (look, top, bottom) => {
  const { manifest } = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === `builtin:results.${look}-vertical`,
  )!;
  const { theme } = CHECKED_LOOKS.find(({ tokens }) => tokens.id === look)!;
  const frame = (finalTag: boolean, data: SceneData, measurer?: TextMeasurer): FrameNode[] =>
    cardFrame(manifest, data, {}, manifest.scene!.natural, theme, measurer, null, [], {
      'scene.finalTag': finalTag,
    });

  it('has the tag in the middle over the grade, clear of everything else', () => {
    expect(byId(frame(false, ONLINE), 'final-tag')).toBeUndefined();
    for (const measurer of [undefined, PESSIMISTIC_MEASURER]) {
      const nodes = frame(true, ONLINE, measurer);
      const { node, x, y } = byId(nodes, 'final-tag')!;
      expect(x + node.width / 2).toBeCloseTo(540, 3);
      expect([y, y + node.height]).toEqual([top, bottom]);
      expect(node.width).toBeLessThan(680);
      const texts = placed(nodes).filter(
        (entry) => entry.node.type === 'text' && entry.y < bottom + 12,
      );
      expect(texts.map((entry) => entry.node.id)).toEqual(['final-tag-text']);
      // Riso prints its grade in both inks.
      const over = checkTextBoxes(nodes, manifest.box).violations.filter(
        ({ a, b }) => a !== `${b}-ink`,
      );
      expect(over).toEqual([]);
    }
    const text = byId(frame(true, ONLINE), 'final-tag-text')!.node as TextFrame;
    expect(text.text).toMatch(/^final result$/i);
    expect(text.size).toBeGreaterThanOrEqual(28);
    if (look === 'visor') expect(text.outline?.width).toBeGreaterThanOrEqual(3);
    expect(
      readsFinalTag(BUILTIN_STYLES, {
        options: {},
        shape: 'horizontal',
        type: 'results',
        styleId: manifest.id,
      }),
    ).toBe(true);
  });
});

describe('a results card whose style knows nothing of the tag', () => {
  it('is told apart from those that can draw it', () => {
    const manifest = scenePackManifest('results') as unknown as StylePackManifest;
    const styles = registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(manifest, [], 'a'.repeat(64)),
    ]);
    expect(
      readsFinalTag(styles, {
        options: {},
        shape: 'horizontal',
        type: 'results',
        styleId: manifest.id,
      }),
    ).toBe(false);
    expect(
      readsFinalTag(BUILTIN_STYLES, {
        options: {},
        shape: 'horizontal',
        type: 'playerCard',
        styleId: 'builtin:playerCard.arc',
      }),
    ).toBe(false);
  });
});
