// A beatmap that has no title, difficulty name or mapper (an unsubmitted local map can lack any
// of them) leaves its part out of the cards: no empty brackets, no "mapped by" with no name
// after it, and no dot between two texts when one of them is gone.
import { describe, expect, it } from 'vitest';
import { extremeFor } from '../../../test-support/extreme-data.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { CHECKED_LOOKS, cardFrame, placed } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';

/** The texts a frame draws, one per text node. */
function textsOf(frame: readonly FrameNode[]): string[] {
  return placed(frame).flatMap(({ node }) => (node.type === 'text' ? [node.text] : []));
}

const EMPTY = extremeFor('card').find((variant) => variant.name === 'empty')!;

/** What a card draws of the empty variant, with the fields of the beatmap given in `parts` filled. */
function textsWith(
  manifestId: string,
  parts: Partial<{ title: string; artist: string; version: string; creator: string }>,
): string[] {
  const manifest = CARD_MANIFESTS.find((entry) => entry.id === manifestId)!;
  const { theme } = CHECKED_LOOKS.find((look) => manifestId.endsWith(`.${look.tokens.id}`))!;
  const settled = statesOf(manifest).find((state) => state.time === 'settle')!;
  const data = { ...EMPTY.scene, beatmap: { ...EMPTY.scene.beatmap, ...parts } };
  return textsOf(cardFrame(manifest, data, settled.options, timeOf(settled, manifest), theme));
}

describe('a beatmap with nothing written on it', () => {
  for (const manifest of CARD_MANIFESTS) {
    if (
      manifest.type === 'playerCard' ||
      manifest.type === 'beatmapCard' ||
      manifest.type === 'results'
    ) {
      it(`${manifest.id} leaves out empty brackets and "mapped by"`, () => {
        const texts = textsWith(manifest.id, {});
        expect(texts.filter((text) => /\[\s*\]/.test(text))).toEqual([]);
        expect(texts.filter((text) => /mapped by\s*$/i.test(text.trim()))).toEqual([]);
        expect(texts).not.toContain('mapped by');
        expect(texts.filter((text) => /^\s*·|·\s*$/.test(text))).toEqual([]);
      });
    }
  }

  it('keeps the mapper and the difficulty name when only the title is missing', () => {
    const results = CARD_MANIFESTS.find((entry) => entry.type === 'results')!;
    const texts = textsWith(results.id, { version: 'Hard', creator: 'Mapper' });
    expect(texts).toContain('[Hard]');
    expect(texts).toContain('mapped by Mapper');
    // An artist and a mapper are written with a dot between them, a lone mapper with none.
    const both = textsWith(results.id, { artist: 'Artist', creator: 'Mapper' });
    expect(both).toContain('Artist · mapped by Mapper');
  });

  it('starts the results header with the difficulty name when the title is missing', () => {
    // The title text is left out, not drawn empty: the version would otherwise start after the
    // gap that belongs between the two.
    const results = CARD_MANIFESTS.find((entry) => entry.type === 'results')!;
    const without = textsWith(results.id, { version: 'Hard' });
    expect(without).toContain('[Hard]');
    // Nothing, not even an empty text, comes before the version in the header.
    expect(without.indexOf('[Hard]')).toBe(0);
    const withTitle = textsWith(results.id, { title: 'Song', version: 'Hard' });
    expect(withTitle).toEqual(expect.arrayContaining(['Song', '[Hard]']));
  });

  for (const type of ['beatmapCard', 'playerCard'] as const) {
    const manifest = CARD_MANIFESTS.find((entry) => entry.type === type)!;

    it(`${type} shows an artist alone without any mapper text`, () => {
      const texts = textsWith(manifest.id, { artist: 'Artist' });
      expect(texts).toContain('Artist');
      expect(texts).not.toContain('mapped by');
      expect(texts.filter((text) => /^\s*·|·\s*$/.test(text))).toEqual([]);
    });

    it(`${type} shows a mapper alone without any artist text`, () => {
      const texts = textsWith(manifest.id, { creator: 'Mapper' });
      expect(texts.filter((text) => /^\s*·|·\s*$/.test(text))).toEqual([]);
      if (type === 'beatmapCard') {
        expect(texts).toContain('mapped by');
        expect(texts).toContain('Mapper');
      } else {
        // The title bar of the player card names the beatmap, not its mapper.
        expect(texts).not.toContain('mapped by');
      }
    });
  }
});
