import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY, starPoints } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** The switch of the set's hard shadow: an option of the packs that have one. */
const SHADOW_PARAM: StyleParam = { key: 'shadow', kind: 'boolean', label: 'Shadow', default: true };

/** A number of the top row: the set's text at the row's size and middle line. */
function number(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'y' | 'size' | 'weight' | 'shadow'> & {
    readonly weight?: number;
  },
): StyleNode {
  return setText(tokens, {
    ...spec,
    y: tokens.topRow.middle,
    size: tokens.topRow.size,
    weight: spec.weight ?? tokens.numberWeight,
    shadow: 'var(--shadow)',
  });
}

/** The star rating so far: a star in the accent and the rating. */
export function starsSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'stars', {
    description: 'The star rating of the beatmap so far, with a star before it.',
    ...boxAndPlace('stars'),
    params: [SHADOW_PARAM],
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and stars != null`,
        width: 'box.width',
        height: 'box.height',
        children: [
          {
            type: 'polygon',
            id: 'star',
            x: tokens.topRow.star.x,
            y: tokens.topRow.middle,
            fill: 'theme.accent',
            points: starPoints(tokens.topRow.star.radius),
          },
          number(tokens, { id: 'value', text: '{stars.text}', x: tokens.topRow.starNumberX }),
        ],
      },
    ],
  });
}

/** The tempo as heard, rounded, with `bpm` after it, ending at the box's inner edge. */
export function bpmSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'bpm', {
    description: 'The tempo of the beatmap.',
    ...boxAndPlace('bpm'),
    params: [SHADOW_PARAM],
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and beatmap.bpm != null`,
        width: 'box.width',
        height: 'box.height',
        children: [
          number(tokens, {
            id: 'value',
            text: '{round(beatmap.bpm ?? 0)}bpm',
            x: 'box.width',
            align: 'right',
          }),
        ],
      },
    ],
  });
}

/** The score, written with a separator between its thousands that the user chooses. */
export function scoreSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'score', {
    description: 'The score with a separator between its thousands.',
    ...boxAndPlace('score'),
    params: [
      {
        key: 'separator',
        kind: 'enum',
        label: 'Thousands separator',
        default: 'space',
        choices: [
          { value: 'space', label: 'Space' },
          { value: 'comma', label: 'Comma' },
          // An enum's value cannot be empty, so none is a word the expression turns into no mark.
          { value: 'none', label: 'None' },
        ],
      },
      SHADOW_PARAM,
    ],
    vars: {
      mark: "var(--separator) == 'space' ? ' ' : var(--separator) == 'comma' ? ',' : ''",
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: [
          number(tokens, {
            id: 'value',
            text: '{thousands(max(0, score), var(--mark))}',
            tabular: true,
            // A score of ten digits is wider than the box: the text is squeezed to fit it.
            maxWidth: 'box.width',
          }),
        ],
      },
    ],
  });
}

/** The accuracy and, after it, the grade in its colour. */
export function accuracySet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'accuracy', {
    description: 'The accuracy with the grade after it.',
    ...boxAndPlace('accuracy'),
    params: [{ key: 'grade', kind: 'boolean', label: 'Grade', default: true }, SHADOW_PARAM],
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: [
          {
            type: 'group',
            id: 'line',
            width: 'box.width',
            layout: { direction: 'row', gap: tokens.topRow.gradeGap, align: 'end' },
            children: [
              number(tokens, {
                id: 'value',
                text: '{accuracy.text}%',
                align: 'right',
                tabular: true,
              }),
              number(tokens, {
                id: 'grade',
                visible: 'var(--grade)',
                text: '{grade}',
                align: 'right',
                weight: 900,
                colour: 'grade.colour',
              }),
            ],
          },
        ],
      },
    ],
  });
}
