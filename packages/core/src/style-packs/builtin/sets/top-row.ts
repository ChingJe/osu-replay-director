import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY, starPoints, onChip } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { sharedPlace } from './vertical/geometry.ts';
import { edgeRoom } from '../line-edges.ts';
import { cutAccuracy, cutBpm, cutScore, cutStars } from './cut-top-row.ts';
import { bracketAccuracy, bracketBpm, bracketScore, bracketStars } from './bracket-top-row.ts';
import { paperAccuracy, paperBpm, paperScore, paperStars } from './paper-top-row.ts';
import { platePalette, setLabel, setManifest, setText } from './tokens.ts';
import type { SetVariant } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type {
  TopRowBlocks,
  TopRowPlain,
  TopRowStacked,
  TopRowTokens,
} from './top-row-token-types.ts';

/** How the numbers of the top row are drawn. */
type TopRowShape = TopRowTokens['shape'];

/** The switch of the set's hard shadow: an option of the packs that have one. */
const SHADOW_PARAM: StyleParam = { key: 'shadow', kind: 'boolean', label: 'Shadow', default: true };

/** The switch of the small label over a number: an option of the packs of a set that has them. */
const LABEL_PARAM: StyleParam = { key: 'label', kind: 'boolean', label: 'Label', default: true };

/** The options of a pack with text: the small label, and the set's hard shadow, when it has them. */
function textOptions(tokens: SetTokens): StyleParam[] {
  return [
    ...(tokens.topRow.shape.kind === 'stacked' || tokens.topRow.shape.kind === 'bracket'
      ? [LABEL_PARAM]
      : []),
    ...(tokens.shadow === null ? [] : [SHADOW_PARAM]),
  ];
}

/** The middle line of a number that stands under a label, or alone in the box without one. */
function stackedMiddle(tokens: SetTokens): string {
  return `var(--label) ? ${tokens.topRow.middle} : box.height / 2`;
}

/** The block under a number that has one (the `blocks` shape), as wide as the box unless `width`. */
function block(id: string, fill: string, width: number | string = 'box.width'): StyleNode {
  return { type: 'rect', id, width, height: 'box.height', fill };
}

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

/**
 * A number of the top row under its label, both centred in the box; without the label (an option)
 * the number is centred in the box's height.
 */
function stacked(
  tokens: SetTokens,
  shape: TopRowStacked,
  label: string,
  value: Parameters<typeof number>[1],
): StyleNode[] {
  return [
    setLabel(tokens, {
      id: 'label',
      text: label,
      visible: 'var(--label)',
      x: 'box.width / 2',
      y: shape.labelY,
      align: 'center',
    }),
    {
      ...number(tokens, { ...value, x: 'box.width / 2', align: 'center' }),
      y: stackedMiddle(tokens),
    },
  ];
}

/** The parts of the stars: a star and the rating on a block or not, or the rating under its label. */
function starsChildren(tokens: SetTokens, shape: TopRowShape): StyleNode[] {
  if (shape.kind === 'stacked') {
    return stacked(tokens, shape, 'Stars', { id: 'value', text: '{stars.text}' });
  }
  // The paper of the stars is in the accent.
  if (shape.kind === 'paper') return paperStars(tokens, shape).map((node) => onChip(node));
  if (shape.kind === 'bracket') return bracketStars(tokens, shape);
  if (shape.kind === 'cut') return cutStars(tokens, shape);
  const plain = shape.kind === 'plain';
  const rating = number(tokens, {
    id: 'value',
    text: '{stars.text}',
    x: shape.star.numberX,
    ...(plain ? {} : { colour: platePalette(tokens).onLight }),
  });
  return [
    ...(plain ? [] : [block('block', 'theme.accent')]),
    {
      type: 'polygon',
      id: 'star',
      x: shape.star.x,
      y: tokens.topRow.middle,
      fill: plain ? 'theme.accent' : platePalette(tokens).onLight,
      points: starPoints(shape.star.radius),
    },
    plain ? rating : onChip(rating),
  ];
}

/** The star rating so far: a star in the accent and the rating. */
export function starsSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'stars', {
    description: 'The star rating of the beatmap so far, with a star before it.',
    ...boxAndPlace('stars'),
    params: textOptions(tokens),
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and stars != null`,
        width: 'box.width',
        height: 'box.height',
        children: starsChildren(tokens, tokens.topRow.shape),
      },
    ],
  });
}

/** The parts of the tempo: its number with the unit after it, or the number under its label. */
function bpmChildren(tokens: SetTokens, shape: TopRowShape): StyleNode[] {
  if (shape.kind === 'paper') return paperBpm(tokens, shape, '{round(beatmap.bpm ?? 0)}');
  if (shape.kind === 'bracket') return bracketBpm(tokens, shape, '{round(beatmap.bpm ?? 0)}');
  if (shape.kind === 'cut') return cutBpm(tokens, shape, '{round(beatmap.bpm ?? 0)}');
  const text = `{round(beatmap.bpm ?? 0)}${tokens.units.bpm}`;
  if (shape.kind === 'stacked') return stacked(tokens, shape, 'BPM', { id: 'value', text });
  const plain = shape.kind === 'plain';
  return [
    ...(plain ? [] : [block('block', 'theme.surface')]),
    number(tokens, {
      id: 'value',
      text,
      x: plain ? 'box.width' : 'box.width / 2',
      align: plain ? 'right' : 'center',
    }),
  ];
}

/** The tempo as heard, rounded, with `bpm` after it, ending at the box's inner edge. */
export function bpmSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'bpm', {
    description: 'The tempo of the beatmap.',
    ...boxAndPlace('bpm'),
    params: textOptions(tokens),
    root: [
      {
        type: 'group',
        id: 'known',
        visible: `${READY} and beatmap.bpm != null`,
        width: 'box.width',
        height: 'box.height',
        children: bpmChildren(tokens, tokens.topRow.shape),
      },
    ],
  });
}

/** The score, written with a separator between its thousands that the user chooses. */
export function scoreSet(tokens: SetTokens): StylePackManifest {
  const { shape } = tokens.topRow;
  const plain = shape.kind === 'plain';
  const value = {
    id: 'value',
    text: '{thousands(max(0, score), var(--mark))}',
    tabular: true,
    // A score of ten digits is wider than the box: the text is squeezed to fit it.
    maxWidth: 'box.width',
  };
  return setManifest(tokens, 'score', {
    description: 'The score with a separator between its thousands.',
    ...boxAndPlace('score'),
    params: [
      {
        key: 'separator',
        kind: 'enum',
        label: 'Thousands separator',
        default: tokens.scoreSeparator,
        choices: [
          { value: 'space', label: 'Space' },
          { value: 'comma', label: 'Comma' },
          // An enum's value cannot be empty, so none is a word the expression turns into no mark.
          { value: 'none', label: 'None' },
        ],
      },
      ...textOptions(tokens),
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
        children:
          shape.kind === 'stacked'
            ? stacked(tokens, shape, 'Score', value)
            : shape.kind === 'paper'
              ? paperScore(tokens, shape, { ...value, tabular: true })
              : shape.kind === 'bracket'
                ? bracketScore(tokens, shape, value.text)
                : shape.kind === 'cut'
                  ? cutScore(tokens, shape, { ...value, tabular: true })
                  : [
                      ...(plain ? [] : [block('block', 'theme.surface')]),
                      number(tokens, {
                        ...value,
                        ...(plain ? {} : { x: 'box.width / 2', align: 'center' as const }),
                      }),
                    ],
      },
    ],
  });
}

/**
 * The room kept for the grade after the accuracy, as an expression: a letter of the grade's
 * size, per letter of the grade, or nothing when the grade is off.
 */
function gradeRoom(tokens: SetTokens): string {
  return `(var(--grade) ? length(grade ?? '') * ${Math.round(tokens.topRow.size * 0.9)} : 0)`;
}

/**
 * The accuracy line of a set without blocks: the accuracy and the grade after it, in a row. The
 * two share the box's width, so that a full "100.00%" with a two-letter grade is drawn smaller
 * to fit it instead of starting left of the box; they stay as they are for any ordinary accuracy.
 */
function accuracyLine(tokens: SetTokens, shape: TopRowPlain): StyleNode {
  const room = gradeRoom(tokens);
  return {
    type: 'group',
    id: 'line',
    width: 'box.width',
    layout: { direction: 'row', gap: shape.gradeGap, align: 'end' },
    children: [
      number(tokens, {
        id: 'value',
        text: '{accuracy.text}%',
        align: 'right',
        tabular: true,
        maxWidth: `box.width - ${shape.gradeGap} * (var(--grade) ? 1 : 0) - ${room}`,
        shrink: 'both',
      }),
      number(tokens, {
        id: 'grade',
        visible: 'var(--grade)',
        text: '{grade}',
        align: 'right',
        weight: 900,
        colour: shape.gradeColour,
        maxWidth: room,
        shrink: 'both',
      }),
    ],
  };
}

/**
 * The accuracy of a set with labels: under its label, the number, the percent sign in the
 * accent and the grade in the ink, in a row that is centred in the box.
 */
function accuracyStacked(tokens: SetTokens, shape: TopRowStacked): StyleNode[] {
  return [
    setLabel(tokens, {
      id: 'label',
      text: 'Accuracy',
      visible: 'var(--label)',
      x: 'box.width / 2',
      y: shape.labelY,
      align: 'center',
    }),
    {
      type: 'group',
      id: 'line',
      // Without the label the line moves to the middle of the box.
      y: `var(--label) ? 0 : box.height / 2 - ${tokens.topRow.middle}`,
      width: 'box.width',
      layout: { direction: 'row', gap: 0, align: 'center' },
      // The three parts share the box's width, so that a full "100.00% SSH" is squeezed to fit
      // it instead of running into the score; they stay as they are for any ordinary accuracy.
      children: [
        number(tokens, {
          id: 'value',
          text: '{accuracy.text}',
          maxWidth: 'box.width * 0.58',
        }),
        number(tokens, {
          id: 'percent',
          text: '%',
          colour: 'theme.accent',
          maxWidth: 'box.width * 0.17',
        }),
        number(tokens, {
          id: 'grade',
          visible: 'var(--grade)',
          text: ' {grade}',
          weight: shape.gradeWeight,
          maxWidth: 'box.width * 0.25',
        }),
      ],
    },
  ];
}

/**
 * The accuracy line of a set with blocks: the accuracy on a block in the text colour and, after
 * a gap, the grade on a block of the surface.
 */
function accuracyBlocks(tokens: SetTokens, shape: TopRowBlocks): StyleNode[] {
  const { accuracyWidth, gradeInk } = shape;
  const gradeX = accuracyWidth + shape.gradeGap;
  const gradeWidth = `box.width - ${gradeX}`;
  return [
    block('block', 'theme.text', accuracyWidth),
    onChip(
      number(tokens, {
        id: 'value',
        text: '{accuracy.text}%',
        x: accuracyWidth / 2,
        align: 'center',
        tabular: true,
        colour: platePalette(tokens).onLight,
      }),
    ),
    {
      type: 'group',
      id: 'grade-block',
      visible: 'var(--grade)',
      x: gradeX,
      width: gradeWidth,
      height: 'box.height',
      children: [
        block('grade-plate', 'theme.surface', gradeWidth),
        number(tokens, {
          id: 'grade',
          text: '{grade}',
          x: `(${gradeWidth}) / 2`,
          align: 'center',
          weight: 900,
          colour: gradeInk,
        }),
      ],
    },
  ];
}

/** The accuracy and, after it, the grade in its colour. */
export function accuracySet(tokens: SetTokens, variant?: SetVariant): StylePackManifest {
  const { shape } = tokens.topRow;
  return setManifest(
    tokens,
    'accuracy',
    {
      description: 'The accuracy with the grade after it.',
      ...sharedPlace('accuracy', variant),
      params: [
        { key: 'grade', kind: 'boolean', label: 'Grade', default: true },
        ...textOptions(tokens),
      ],
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children:
            shape.kind === 'stacked'
              ? accuracyStacked(tokens, shape)
              : shape.kind === 'plain'
                ? [accuracyLine(tokens, shape)]
                : shape.kind === 'paper'
                  ? paperAccuracy(tokens, shape)
                  : shape.kind === 'bracket'
                    ? bracketAccuracy(tokens, shape, edgeRoom(variant?.edge))
                    : shape.kind === 'cut'
                      ? cutAccuracy(tokens, shape)
                      : accuracyBlocks(tokens, shape),
        },
      ],
    },
    variant,
  );
}
