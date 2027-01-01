/** The difficulty and the mapper on the cards of two plays: one is cut, the other is always whole. */
import { describe, expect, it } from 'vitest';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { statesOf } from '../src/style-folders/card-states.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { cardFrame, lookOfCard } from './card-fixtures.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';

const PAIRS = CARD_MANIFESTS.filter(({ plays }) => plays === 2);
const TALL_PAIRS = PAIRS.filter(({ orientation }) => orientation === 'vertical');
const DIFFICULTY = 'Undertow of the Thousandth Night';
const TITLE = 'Copper Tide (The Lighthouse Keeper’s Extended Cut)';
/** The cards whose design gives the mapper a line of its own. */
const UNDER = ['arcade', 'facet', 'visor'].map((look) => `builtin:results.${look}-pair-vertical`);

interface Written {
  readonly text: string;
  readonly size: number;
  readonly y: number;
}

/** The texts of a settled card as drawn, by the id of their node. */
function written(
  manifest: StylePackManifest,
  beatmap: Partial<SceneData['beatmap']>,
): Map<string, Written> {
  const state = statesOf(manifest).find(({ name }) => name.startsWith('long names'))!;
  const second = state.second!;
  const withBeatmap = (data: SceneData): SceneData => ({
    ...data,
    beatmap: { ...data.beatmap, title: TITLE, version: DIFFICULTY, ...beatmap },
  });
  const { theme } = lookOfCard(manifest.id);
  const frame = cardFrame(
    manifest,
    { ...state, data: withBeatmap(state.data), second: withBeatmap(second) },
    state.options,
    manifest.scene!.settle!,
    theme,
    fontMeasurer(theme.fonts),
  );
  const texts = new Map<string, Written>();
  const walk = (nodes: readonly FrameNode[], top: number, scale: number): void => {
    for (const node of nodes) {
      const y = top + node.y * scale;
      if (node.type === 'group') {
        const inner = scale * node.scaleY;
        walk(node.children, y + node.originY * (scale - inner), inner);
      } else if (node.type === 'text') {
        texts.set(node.id ?? '', { text: node.text, size: node.size * node.shrink * scale, y });
      }
    }
  };
  walk(frame, 0, 1);
  return texts;
}

describe.each(PAIRS.map((manifest) => [manifest.id, manifest] as const))('%s', (id, manifest) => {
  const tall = manifest.orientation === 'vertical';
  const least = tall ? 28 : 20;
  const mapperOf = (texts: ReadonlyMap<string, Written>): Written =>
    texts.get('mapper') ?? texts.get('mapper-below')!;

  it.each(['Quenby', 'Quenbyofcopper7', 'WWWWWWWWWWWWWWW'])(
    'cuts a long difficulty and keeps the name of %s whole',
    (creator) => {
      const texts = written(manifest, { creator });
      expect(mapperOf(texts).text).toBe(`mapped by ${creator}`);
      expect(mapperOf(texts).size).toBeGreaterThanOrEqual(least - 1e-6);
      const version = texts.get('version')!;
      expect(version.size).toBeGreaterThanOrEqual(least - 1e-6);
      expect(version.text.replace(/[[\]…]/gu, '').length).toBeGreaterThanOrEqual(8);
      expect(`[${DIFFICULTY}]`.startsWith(version.text.replace('…', ''))).toBe(true);
    },
  );

  it('keeps the mapper beside a short difficulty, or under it where the design has it there', () => {
    const texts = written(manifest, { version: 'Undertow', creator: 'Quenby' });
    const under = UNDER.includes(id);
    expect(texts.get('version')!.text).toBe('[Undertow]');
    expect(mapperOf(texts).text).toBe('mapped by Quenby');
    expect(texts.has('mapper-below')).toBe(under);
    expect(texts.has('mapper')).toBe(!under);
  });

  it.each([
    ['Undertow', 'WWWWWWWWWWWWWWW'],
    ['Ex', 'WWWWWWWWWWWWWWW'],
    ['Thirteen Deep', 'MAGNOMAMMOTH'],
    ['Undertow', 'WWWWWW'],
    ['', 'WWWWWWWWWWWWWWW'],
    ['', 'MAGNOMAMMOTH'],
  ])('writes the difficulty “%s” by %s whole and no smaller than it may be', (version, creator) => {
    const texts = written(manifest, { version, creator });
    expect(texts.get('version')?.text).toBe(version === '' ? undefined : `[${version}]`);
    expect(mapperOf(texts).text).toBe(`mapped by ${creator}`);
    for (const key of ['version', 'mapper', 'mapper-below', 'stars-number']) {
      expect(texts.get(key)?.size ?? least, key).toBeGreaterThanOrEqual(least - 1e-6);
    }
  });

  it('gives a mapper of 15 letters a line of its own where the difficulty has no room beside', () => {
    const texts = written(manifest, { creator: 'Quenbyofcopper7' });
    const beside = !tall && id.startsWith('builtin:beatmapCard.');
    expect(texts.has('mapper')).toBe(beside);
    expect(texts.has('mapper-below')).toBe(!beside);
    if (!beside) {
      const [version, mapper] = [texts.get('version')!, texts.get('mapper-below')!];
      expect(mapper.y - version.y).toBeGreaterThan(mapper.size);
    }
  });

  it('has the mapper without a difficulty, and the difficulty without a mapper', () => {
    expect(mapperOf(written(manifest, { version: '' })).text).toBe(
      'mapped by Quenby of the Copper Tide',
    );
    const texts = written(manifest, { creator: '' });
    expect(texts.get('version')!.text).toMatch(/^\[Undertow of/u);
    expect(mapperOf(texts)).toBeUndefined();
  });
});

describe.each(TALL_PAIRS.map((manifest) => [manifest.id, manifest] as const))(
  '%s',
  (_id, manifest) => {
    it.each(['MASTER', 'ANOTHER', 'MAXIMUM', 'Insane'])(
      'cuts the difficulty %s for no mapper of 6 to 15 letters',
      (version) => {
        for (const name of ['Quenbyofcopperx', 'MAGNOMAMMOTHIAN', 'W'.repeat(15)]) {
          for (let length = 6; length <= name.length; length++) {
            const creator = name.slice(0, length);
            const texts = written(manifest, { version, creator });
            expect(texts.get('version')!.text, creator).toBe(`[${version}]`);
            expect((texts.get('mapper') ?? texts.get('mapper-below')!).text).toBe(
              `mapped by ${creator}`,
            );
          }
        }
      },
    );
  },
);
