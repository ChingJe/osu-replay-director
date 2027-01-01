/** Block goes out a block at a time, or its blocks fall. */

import type { StyleNode } from '../../../../types.ts';
import { find, isPanel, partsOf, sideOf } from '../card-parts.ts';
import type { CardKind } from '../card-parts.ts';
import { moved } from '../writer.ts';
import type { CardExits } from '../writer.ts';

/** What goes out together, the last to have come in first and the plate under it all last. */
const STEPS: Readonly<Partial<Record<CardKind, readonly (readonly string[])[]>>> = {
  beatmap: [
    ['facts-row', 'middle-divider'],
    ['left-player', 'right-player'],
    ['chart-row'],
    ['bars-row'],
    ['panel-clip'],
    ['ranked-slot', 'mods-slot', 'stars-slot'],
    ['titles', 'thumb-slot'],
    ['banner-box'],
  ],
  player: [
    ['facts-row'],
    ['chart-row'],
    ['badges-row'],
    ['panel-clip', 'panel-shadow', 'panel-offline-clip', 'panel-offline-shadow'],
    ['standing', 'play-info'],
    ['name-block', 'off-name-block'],
    ['avatar', 'avatar-offline'],
    [
      'banner',
      'banner-frame',
      'banner-cut',
      'banner-framed',
      'banner-offline',
      'banner-offline-frame',
      'banner-offline-cut',
      'banner-offline-framed',
    ],
  ],
  results: [
    ['source', 'credit'],
    ['middle-table'],
    ['middle-difference'],
    ['left-figure-block', 'right-figure-block'],
    ['left-grade', 'right-grade'],
    ['left-player-row', 'right-player-row', 'middle-final'],
    ['counts-at'],
    ['accuracy-row', 'pp-row'],
    ['combo-row', 'score-block', 'final-tag-at'],
    ['grade-mods'],
    ['grade-circle', 'grade-letter', 'grade-letter-ink'],
    ['best-scores'],
    ['rank-block', 'left-graph', 'left-difficulty'],
    ['player-row'],
    ['head', 'difficulty'],
  ],
};

/** How many steps a card without its own order goes in. */
const EVEN_STEPS = 8;
const BLINK_MS = 50;
const BLINKS_MS = 420;

function stepsOf(kind: CardKind, card: StyleNode): StyleNode[][] {
  const written = STEPS[kind];
  if (written === undefined) {
    const parts = [...partsOf(kind, card)].reverse();
    const per = Math.max(1, Math.round(parts.length / EVEN_STEPS));
    return Array.from({ length: Math.ceil(parts.length / per) }, (_, i) =>
      parts.slice(i * per, (i + 1) * per),
    );
  }
  return written
    .map((ids) => ids.flatMap((id) => find(card, id) ?? []))
    .filter((step) => step.length > 0);
}

/** The groups of blocks that fall one after the other: the lowest first. */
function falling(kind: CardKind, card: StyleNode): StyleNode[][] {
  const parts = partsOf(kind, card);
  if (kind === 'vertical-results') return [parts.slice(-4), parts.slice(0, -4)];
  if (kind === 'results') {
    return [
      parts.filter((node) => sideOf(node) === 'right'),
      parts.filter((node) => sideOf(node) === 'middle'),
      parts.filter((node) => ['left', 'top', 'top-right'].includes(sideOf(node))),
    ];
  }
  return [parts.filter(isPanel), parts.filter((node) => !isPanel(node))];
}

export const BLOCK_EXITS: CardExits = [
  {
    value: 'blockByBlock',
    label: 'Block by block',
    ms: BLINKS_MS,
    write({ kind, card, move }) {
      const steps = stepsOf(kind, card);
      const apart = (BLINKS_MS - BLINK_MS) / Math.max(1, steps.length - 1);
      steps.forEach((nodes, i) => {
        for (const node of nodes) {
          move(node, { opacity: 0 }, { at: Math.round(i * apart), ms: BLINK_MS, ease: 'linear' });
        }
      });
    },
  },
  {
    value: 'drop',
    label: 'Drop',
    ms: 420,
    write({ kind, card, move, vanish }) {
      const groups = falling(kind, card);
      const apart = groups.length === 2 ? 90 : 60;
      const drop = kind === 'vertical-results' ? 1700 : 1100;
      groups.forEach((group, i) => {
        for (const node of group) {
          const step = { at: i * apart, ms: 420 - (groups.length - 1) * apart };
          move(node, { translate: moved(node, 0, drop) }, step);
          vanish(node);
        }
      });
    },
  },
];
