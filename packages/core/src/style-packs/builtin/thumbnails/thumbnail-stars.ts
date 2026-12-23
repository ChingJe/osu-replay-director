/**
 * The star rating across the top of the thumbnail: the mark (a tab, a word or a paper tab) and
 * the number beside it.
 */

import type { StyleNode } from '../../types.ts';
import type { PaperStarTab, SetLook, StarTab } from './thumbnail-set-looks.ts';
import { paperTab } from './thumbnail-paper.ts';
import { bracketTag } from '../bracket-draw.ts';
import { setText } from './thumbnail-set-plates.ts';

/** Where the star rating's number ends at the most (the tab, then a rating of two digits, in the built-in fonts). */
export const STARS_END = 812;

/** The star rating's left edge. */
export const STARS_X = 470;
/** The gap between the rating's mark and its number, and the least the number is shrunk to. */
const STARS_GAP = 16;
const STARS_MIN_SHRINK = 0.5;
/** How wide the mark of the rating is: the tab's size, or the word STARS at its widest in the shipped body fonts (93.8 in Inter, with its spacing). */
const STARS_TAB_WIDTH = 92;
const STARS_WORD_WIDTH = 96;

/** The word STARS in the tab's ink. */
function wordMark(look: SetLook, tab: Extract<StarTab, { kind: 'word' }>): StyleNode {
  const word = setText({
    outline: look.outline,
    id: 'stars-word',
    role: 'body',
    text: 'STARS',
    x: 0,
    y: 46.5,
    size: 22,
    weight: look.weight.pill,
    colour: tab.ink,
    spacing: 0.2,
  });
  return look.bracket.kind === 'none' ? word : bracketTag(word, look.bracket.word, 22);
}

/** A block, an arrow or a slanted tab with two chevrons on it. */
function chevronTab(
  tab: Exclude<StarTab, { kind: 'word' } | { kind: 'diamond' } | PaperStarTab>,
): StyleNode {
  const outline = (): StyleNode => {
    if (tab.kind === 'block') {
      return { type: 'rect', id: 'stars-plate', width: 92, height: 64, fill: tab.fill };
    }
    return {
      type: 'polygon',
      id: 'stars-plate',
      points:
        tab.kind === 'arrow'
          ? [
              [0, 0],
              [92, 0],
              [92, 39.7],
              [46, 64],
              [0, 39.7],
            ]
          : [
              [0, 0],
              [92, 0],
              [75.4, 64],
              [16.6, 64],
            ],
      fill: tab.fill,
    };
  };
  return {
    type: 'group',
    id: 'stars-tab',
    width: STARS_TAB_WIDTH,
    height: 64,
    children: [
      outline(),
      ...[19.5, 28.5].map((foot, index): StyleNode => ({
        type: 'polygon',
        id: `stars-chevron-${index + 1}`,
        x: 28,
        y: 11,
        points: [
          [9, foot],
          [18, foot - 9],
          [27, foot],
        ],
        stroke: { width: 3.9, colour: tab.ink, cap: 'round', join: 'round' },
      })),
    ],
  };
}

/** A diamond in the accent with a smaller one cut into it in the surface colour. */
function diamondTab(tab: Extract<StarTab, { kind: 'diamond' }>): StyleNode {
  return {
    type: 'group',
    id: 'stars-tab',
    width: STARS_TAB_WIDTH,
    height: 64,
    children: [
      {
        type: 'polygon',
        id: 'stars-plate',
        x: 22,
        points: [
          [32, 0],
          [64, 32],
          [32, 64],
          [0, 32],
        ],
        fill: tab.fill,
      },
      {
        type: 'polygon',
        id: 'stars-inner',
        x: 22,
        points: [
          [32, 14],
          [50, 32],
          [32, 50],
          [14, 32],
        ],
        stroke: { width: 5, colour: 'theme.surfaceSolid', join: 'miter' },
      },
    ],
  };
}

/** The mark in front of the rating. */
function starsMark(look: SetLook): StyleNode {
  const { tab } = look;
  if (tab.kind === 'paper') return paperTab(tab, STARS_TAB_WIDTH);
  if (tab.kind === 'word') return wordMark(look, tab);
  if (tab.kind === 'diamond') return diamondTab(tab);
  return chevronTab(tab);
}

/**
 * The mark and the number of the star rating across the top. The number has the room up to
 * `STARS_END`, where the pp's room begins, and is shrunk to fit it: a rating of two digits in a wide
 * numbers font would otherwise run into the pp.
 */
export function stars(look: SetLook): StyleNode {
  // The word in brackets is wider than the word by the room the brackets take at its sides.
  const bracketRoom =
    look.bracket.kind === 'none' ? 0 : look.bracket.word.pad[1] + look.bracket.word.pad[3];
  const markWidth = look.tab.kind === 'word' ? STARS_WORD_WIDTH + bracketRoom : STARS_TAB_WIDTH;
  return {
    type: 'group',
    id: 'stars',
    visible: 'token.stars != null',
    x: STARS_X,
    y: 0,
    layout: { direction: 'row', gap: STARS_GAP },
    children: [
      starsMark(look),
      setText({
        outline: look.outline,
        id: 'stars-value',
        role: 'numbers',
        text: '{token.stars}',
        x: 0,
        y: 50,
        size: 84,
        weight: look.weight.mid,
        colour: look.stars,
        shadow: look.numberShadow,
        extra: {
          maxWidth: STARS_END - STARS_X - markWidth - STARS_GAP,
          shrink: 'both',
          minShrink: STARS_MIN_SHRINK,
        },
      }),
    ],
  };
}
