/**
 * The set's optional stars style: the rating and a star on a leaning plate in the colour of the
 * difficulty, in the ink that reads on that colour. The colour is the `stars.colour` value; this
 * file only puts it on the plate.
 */

import type { StylePackManifest } from '../../types.ts';
import { READY, starPoints } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { plateInk, setManifest, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { BadgePlain } from './variant-token-types.ts';

/** The plate's colour: the difficulty's (`stars.colour`), or the accent with the option off. */
const PLATE = 'var(--difficulty) ? stars.colour : theme.accent';

/**
 * The star rating on a leaning plate in the colour of the difficulty, which changes as the rating
 * rises during the play; the star and the rating are dark or light, whichever reads on the plate.
 */
export function starsBadgeSet(tokens: SetTokens, shape: BadgePlain): StylePackManifest {
  const { width, height } = boxAndPlace('stars').box;
  const ink = plateInk('var(--plate)', shape.ink);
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
          children: [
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
          ],
        },
      ],
    },
    { id: 'badge', name: 'Difficulty badge' },
  );
}
