/**
 * The rows of the best scores on the results cards: the title and the line under it stop short
 * of the pp, whatever its width, in every look.
 */
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { CHECKED_LOOKS, ONLINE, cardFrame, placed } from './card-fixtures.ts';

const LONG_TITLES = [
  'A Considerably Long Song Title That Keeps Going On And On',
  'Another Rather Long Title With Many Words In It',
  'Short',
];

/** The sample play with the player's best scores all worth `pp`, with long titles among them. */
function withPp(pp: number): typeof ONLINE {
  const website = ONLINE.online!;
  const scores = website.topPlays.map((score, at) => ({
    ...score,
    pp,
    beatmap: { ...score.beatmap!, title: LONG_TITLES[at % LONG_TITLES.length]! },
  }));
  return { ...ONLINE, online: { ...website, topPlays: scores, topPlayIndex: null } };
}

describe('the rows of the best scores', () => {
  for (const manifest of CARD_MANIFESTS.filter((entry) => entry.type === 'results')) {
    const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
    for (const pp of [98, 857, 1857, 12_345]) {
      it(`${manifest.id}: a pp of ${pp} leaves the title and the line their own room`, () => {
        const frame = cardFrame(manifest, withPp(pp), {}, manifest.scene!.settle!, theme);
        const nodes = placed(frame);
        const of = (id: string) => nodes.filter((entry) => entry.node.id === id);
        const titles = of('row-title');
        const lines = of('row-line');
        const pps = of('row-pp');
        expect(pps.length).toBeGreaterThan(3);
        expect(titles).toHaveLength(pps.length);
        expect(lines).toHaveLength(pps.length);
        for (const [at, ppText] of pps.entries()) {
          const text = ppText.node as TextFrame;
          expect(text.text).toBe(`${pp.toLocaleString('en-US')}pp`);
          const ppLeft = ppText.x - text.textWidth;
          const title = titles[at]!;
          const line = lines[at]!;
          expect(title.x + (title.node as TextFrame).textWidth).toBeLessThanOrEqual(ppLeft);
          expect(line.x + line.node.width * Math.abs(line.node.scaleX)).toBeLessThanOrEqual(ppLeft);
          // A pp of three digits or fewer reserves what it always did: a long title takes the
          // rest of the row; a wider pp takes more of it.
          if (at === 0) {
            const room = 368 - 116 - (pp < 1000 ? 86 : 0);
            const width = (title.node as TextFrame).textWidth;
            if (pp < 1000) expect(width).toBeCloseTo(room);
            else expect(width).toBeLessThan(room);
          }
        }
      });
    }
  }
});
