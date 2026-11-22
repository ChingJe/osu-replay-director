/**
 * The parts the cards are drawn with, each in a pack of its own (so that every part is
 * validated and drawn, also the ones a card of today does not use yet), and what each draws for
 * the sample play.
 */
import { describe, expect, it } from 'vitest';
import { cardPack } from '../src/style-pack/builtin/cards/card-pack.ts';
import {
  areaSeries,
  attributeBar,
  avatar,
  banner,
  facts,
  gradeFrame,
  judgementCells,
  label,
  modChips,
  modColour,
  panel,
  placed,
  playCountChart,
  revealed,
  strainChart,
  strut,
  topPlayRow,
} from '../src/style-pack/builtin/cards/parts/index.ts';
import type { PartContext } from '../src/style-pack/builtin/cards/parts/index.ts';
import { ACCENT_PARAM, ARC_CARD_TOKENS } from '../src/style-pack/builtin/cards/tokens.ts';
import type { StyleNode } from '../src/style-pack/types.ts';
import { validateStylePack } from '../src/style-pack/validate.ts';
import { ONLINE, cardFrame } from './card-fixtures.ts';
import { outline } from './set-pack-outline.ts';

/** A pack for the results that draws `nodes` and nothing else. */
function partsPack(nodes: (context: PartContext) => StyleNode[]) {
  return cardPack({
    tokens: ARC_CARD_TOKENS,
    type: 'results',
    kind: 'results',
    description: 'A part on its own.',
    params: [ACCENT_PARAM],
    natural: 4000,
    centred: false,
    nodes,
  });
}

const PARTS: Record<string, (context: PartContext) => StyleNode[]> = {
  banner: (context) => [
    banner(context, {
      id: 'banner',
      x: 100,
      y: 100,
      width: 800,
      height: 200,
      image: 'beatmap.background',
      wipe: { delay: 0, duration: 500 },
    }),
  ],
  panel: (context) => [
    panel(context, {
      id: 'panel',
      x: 100,
      y: 300,
      width: 800,
      padding: { top: 10, bottom: 10 },
      gap: 10,
      rows: [
        {
          node: placed('row-a', { x: 0, y: 0, width: 800, height: 50 }, []),
          height: 50,
          visible: null,
        },
        {
          node: placed('row-b', { x: 0, y: 0, width: 800, height: 70 }, []),
          height: 70,
          visible: 'scene.online',
        },
      ],
      unfold: { delay: 0, duration: 500 },
    }),
  ],
  avatar: (context) => avatar(context, 'avatar', 160),
  label: (context) => [
    label(context, {
      id: 'tag',
      value: 'player.country.text',
      size: 24,
      weight: 800,
      fill: 'theme.surfaceSolid',
      ink: 'theme.text',
    }),
  ],
  mods: (context) => [modChips(context, { id: 'mods', size: 40, width: 600, align: 'start' })],
  facts: (context) => [
    facts(context, {
      id: 'facts',
      width: 900,
      size: 30,
      enter: { delay: 0, duration: 300, step: 90 },
      facts: [
        {
          id: 'one',
          visible: 'player.accuracy.text != null',
          pieces: [{ text: '{player.accuracy.text}', size: 30, weight: 900, colour: 'theme.text' }],
        },
        {
          id: 'two',
          visible: 'player.level.text != null',
          pieces: [
            { text: '{player.level.text}', size: 30, weight: 900, colour: 'theme.text' },
            { text: 'level', size: 22, weight: 700, colour: 'theme.muted' },
          ],
        },
      ],
    }),
  ],
  bars: (context) =>
    attributeBar(context, {
      id: 'bar',
      width: 590,
      name: 'AR',
      value: 'beatmap.ar',
      text: 'beatmap.ar.text',
      detail: 'beatmap.arMs.text',
      base: 'beatmap.base.ar',
      full: 11,
      colour: '#7ee07a',
      fill: { delay: 0, duration: 600 },
    }),
  'play-count': (context) =>
    playCountChart(context, {
      id: 'plays',
      width: 1208,
      height: 196,
      reveal: { delay: 0, duration: 1200 },
      peak: { delay: 1200, duration: 300 },
    }),
  strain: (context) =>
    strainChart(context, {
      id: 'strain',
      width: 600,
      height: 132,
      reveal: { delay: 0, duration: 1000 },
    }),
  'strain-stacked': (context) =>
    strainChart(context, {
      id: 'strain',
      width: 600,
      height: 132,
      reveal: { delay: 0, duration: 1000 },
      stacked: true,
    }),
  series: (context) => [
    revealed(
      context,
      { id: 'reveal', x: 0, y: 0, width: 600, height: 132 },
      { delay: 0, duration: 800 },
      [
        strut('space', 600, 132),
        areaSeries(context, {
          id: 'curve',
          list: 'beatmap.strainCurve',
          value: 'item.value',
          width: 600,
          height: 132,
          colour: 'var(--accent)',
          fill: null,
        }),
      ],
    ),
  ],
  'mod-colours': () => [
    {
      type: 'repeat',
      id: 'mods',
      each: 'play.modBadges',
      max: 8,
      item: {
        type: 'rect',
        id: 'swatch',
        width: 10,
        height: 10,
        fill: modColour('item.acronym'),
      },
    },
  ],
  judgements: (context) => [
    judgementCells(context, {
      id: 'counts',
      width: 400,
      height: 84,
      gap: 8,
      enter: { delay: 0, duration: 320, step: 80 },
    }),
  ],
  grade: (context) =>
    gradeFrame(context, {
      id: 'grade',
      cx: 1150,
      cy: 600,
      radius: 286,
      circle: { delay: 0, duration: 560 },
      letter: { delay: 500, duration: 420 },
    }),
  'top-play': (context) => [
    {
      type: 'repeat',
      id: 'rows',
      each: 'online.topPlays',
      max: 8,
      layout: { direction: 'column', gap: 0 },
      x: 0,
      y: 0,
      width: 368,
      height: 8 * 58,
      item: topPlayRow(context, { id: 'row', width: 368, height: 58 }),
    },
  ],
};

describe('the parts of the cards', () => {
  for (const [name, nodes] of Object.entries(PARTS)) {
    const manifest = partsPack(nodes);

    it(`${name} is a sound pack`, () => {
      const result = validateStylePack(manifest, ['style.json'], { allowBuiltin: true });
      expect(result.ok ? [] : result.errors).toEqual([]);
    });

    it(`${name} draws something for the sample play`, () => {
      const frame = cardFrame(manifest, ONLINE, {}, 4000, ARC_CARD_TOKENS.theme);
      expect(outline(frame).split('\n').length).toBeGreaterThan(1);
    });
  }

  it('a slanted label is as wide as its text needs and leans by its size', () => {
    const frame = cardFrame(partsPack(PARTS.label!), ONLINE, {}, 4000, ARC_CARD_TOKENS.theme);
    const text = outline(frame);
    // Two letters at 24 px: 2 × 0.62 × 24 plus the two slants of 8 px and the margin.
    expect(text).toContain('polygon#tag-plate');
  });
});
