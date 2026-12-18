/**
 * A text that stands on the picture is printed by a look on paper in the inks of text on the
 * picture, with the second ink's shadow beside it when it is `printed` and without when it is
 * `plain`; a look without paper, and a text that does not say it is on the picture, draw the
 * theme's colours as they are.
 */
import { describe, expect, it } from 'vitest';
import { Motions } from '../src/style-packs/builtin/cards/motion.ts';
import { PLAIN, PRINTED, cardText } from '../src/style-packs/builtin/cards/parts/common.ts';
import type { PartContext } from '../src/style-packs/builtin/cards/parts/common.ts';
import { Tests } from '../src/style-packs/builtin/cards/tests.ts';
import { ARC_CARD_TOKENS } from '../src/style-packs/builtin/cards/looks/arc.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import type { CardTokens } from '../src/style-packs/builtin/cards/token-types.ts';

const RISO = CARD_LOOKS.find((look) => look.id === 'riso')!;

function contextOf(tokens: CardTokens): PartContext {
  return { tokens, motions: new Motions(), tests: new Tests() };
}

const TEXT = { id: 'name', text: '{player.name}', size: 40, weight: 700 } as const;

describe('text on the picture of a card', () => {
  const paper = RISO.paper.kind === 'paper' ? RISO.paper : expect.unreachable();

  it('is written in the picture inks, with the second ink beside it when printed', () => {
    const ink = cardText(contextOf(RISO), {
      ...TEXT,
      colour: 'theme.text',
      onPicture: PRINTED.ink,
    });
    expect(ink.colour).toBe(paper.picture.ink);
    expect(ink.shadow).toEqual(paper.shadow);
    const muted = cardText(contextOf(RISO), {
      ...TEXT,
      colour: 'theme.muted',
      onPicture: PRINTED.muted,
    });
    expect(muted.colour).toBe(paper.picture.muted);
    expect(muted.shadow).toEqual(paper.shadow);
  });

  it('is written in the picture inks alone when plain', () => {
    const ink = cardText(contextOf(RISO), { ...TEXT, colour: 'theme.text', onPicture: PLAIN.ink });
    expect(ink.colour).toBe(paper.picture.ink);
    expect(ink.shadow).toBeUndefined();
    const muted = cardText(contextOf(RISO), {
      ...TEXT,
      colour: 'theme.muted',
      onPicture: PLAIN.muted,
    });
    expect(muted.colour).toBe(paper.picture.muted);
    expect(muted.shadow).toBeUndefined();
  });

  it('keeps the colour it was given when it does not stand on the picture', () => {
    const plated = cardText(contextOf(RISO), { ...TEXT, colour: 'theme.text' });
    expect(plated.colour).toBe('theme.text');
    expect(plated.shadow).toBeUndefined();
  });

  it('is ignored by a look without paper', () => {
    const plain = cardText(contextOf(ARC_CARD_TOKENS), {
      ...TEXT,
      colour: 'theme.text',
      onPicture: PRINTED.ink,
      flat: true,
    });
    expect(plain.colour).toBe('theme.text');
    expect(plain.shadow).toBeUndefined();
  });
});
