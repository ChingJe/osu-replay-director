// What a paper print says when the tree it prints is not the one it was written against: the
// error names the card or thumbnail, and the node it did not find.
import { describe, expect, it } from 'vitest';
import { onPaperIfAsked } from '../src/style-packs/builtin/cards/paper-print.ts';
import { paperHitError } from '../src/style-packs/builtin/sets/paper-hit-error.ts';
import { RISO_TOKENS } from '../src/style-packs/builtin/sets/riso.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import { printThumbnailOnPaper } from '../src/style-packs/builtin/thumbnails/paper-print.ts';
import { THUMBNAIL_LOOKS } from '../src/style-packs/builtin/thumbnails/thumbnail-set-looks.ts';
import type { StyleNode } from '../src/style-packs/types.ts';

const EMPTY: StyleNode[] = [{ type: 'group', id: 'empty', children: [] }];

describe('a paper print of a tree without the nodes it prints', () => {
  const riso = CARD_LOOKS.find((tokens) => tokens.id === 'riso')!;

  it('names the card and the missing node', () => {
    for (const kind of ['playerCard', 'beatmapCard', 'results'] as const) {
      expect(() => onPaperIfAsked(riso, kind, structuredClone(EMPTY)), kind).toThrow(
        new RegExp(`Printing the ${kind} card on paper: No node "[^"]+" in the tree`),
      );
    }
  });

  it('names the thumbnail and the missing node', () => {
    expect(() =>
      printThumbnailOnPaper(THUMBNAIL_LOOKS.riso.paper!, structuredClone(EMPTY)),
    ).toThrow(/Printing the thumbnail on paper: No node "[^"]+" in the tree/);
  });

  it('names the hit error pack and the missing node', () => {
    const { bar } = RISO_TOKENS.hitError;
    if (bar.kind !== 'paper') throw new Error('the riso hit error bar is not on paper');
    const known: StyleNode = { type: 'group', id: 'known', children: [] };
    expect(() => paperHitError(RISO_TOKENS, bar, known)).toThrow(
      /Printing the hit error pack on paper: No node "panel" in the tree/,
    );
  });

  it('leaves the tree of a look that is not on paper as it is', () => {
    const arc = CARD_LOOKS.find((tokens) => tokens.id === 'arc')!;
    const nodes = structuredClone(EMPTY);
    expect(onPaperIfAsked(arc, 'results', nodes)).toEqual(EMPTY);
  });
});
