/** The set's optional stars style: the rating with the colour of the difficulty (`stars.colour`). */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, starPoints } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import {
  bracketBadge,
  blocksBadge,
  cutBadge,
  paperBadge,
  slabsBadge,
} from './stars-badge-plates.ts';
import { plateInk, setManifest, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { BadgePlain, BadgeShape } from './badge-token-types.ts';

/** The plate's colour: the difficulty's (`stars.colour`), or the accent with the option off. */
const PLATE = 'var(--difficulty) ? stars.colour : theme.accent';

/** The rating and a star on one leaning plate, dark or light, whichever reads on the plate. */
function plainBadge(tokens: SetTokens, shape: BadgePlain): StyleNode[] {
  const { width, height } = boxAndPlace('stars').box;
  const ink = plateInk('var(--plate)', shape.ink);
  return [
    slantedPlate(tokens, {
      id: 'plate',
      side: 'left',
      width,
      height,
      fill: 'var(--plate)',
      lean: shape.lean,
    }),
    {
      type: 'polygon',
      id: 'star',
      x: shape.star.x,
      y: height / 2,
      fill: ink,
      points: starPoints(shape.star.radius, shape.star.inner),
    },
    setText(tokens, {
      id: 'value',
      text: '{stars.text}',
      x: shape.numberX,
      y: tokens.topRow.middle,
      size: tokens.topRow.size,
      weight: tokens.numberWeight,
      colour: ink,
      tabular: true,
      shadow: false,
    }),
  ];
}

/** The nodes of the badge as the set draws it. */
function badgeNodes(tokens: SetTokens, shape: BadgeShape): StyleNode[] {
  switch (shape.kind) {
    case 'plain':
      return plainBadge(tokens, shape);
    case 'blocks':
      return blocksBadge(tokens, shape);
    case 'slabs':
      return slabsBadge(tokens, shape);
    case 'paper':
      return paperBadge(tokens, shape);
    case 'bracket':
      return bracketBadge(tokens, shape);
    case 'cut':
      return cutBadge(tokens, shape);
  }
}

export function starsBadgeSet(tokens: SetTokens, shape: BadgeShape): StylePackManifest {
  return setManifest(
    tokens,
    'stars',
    {
      description: 'The star rating on a plate in the colour of the difficulty.',
      ...boxAndPlace('stars'),
      params: [
        {
          key: 'difficulty',
          kind: 'boolean',
          label: 'Difficulty colour',
          default: true,
          help: 'The plate in the colour of the star rating; off, in the theme accent.',
        },
      ],
      vars: { plate: PLATE },
      root: [
        {
          type: 'group',
          id: 'known',
          visible: `${READY} and stars != null`,
          width: 'box.width',
          height: 'box.height',
          children: badgeNodes(tokens, shape),
        },
      ],
    },
    { id: 'badge', name: 'Difficulty badge' },
  );
}
