import type { StyleNode, StylePackManifest, StyleParam } from '../../../types.ts';
import { BOARD_VARS, ORDER_PARAM, SIZE_PARAM, boardRoot } from '../../leaderboard-shared.ts';
import { ACCENT_PARAM, READY, SHOW_MODS_PARAM } from '../../shared.ts';
import { GEM_FACETS_PARAM } from '../../gem-draw.ts';
import { BREAK_FLASH, breakKeyframes } from '../counters.ts';
import { healthSet } from '../health.ts';
import { verticalHitErrorSet } from '../hit-error.ts';
import { strainGraphSet } from '../strain-graph.ts';
import { accuracySet } from '../top-row.ts';
import { PP_GLIDE, setManifest } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalTokens } from '../variant-token-types.ts';
import { bracketDrawing } from './brackets.ts';
import { aloneSize } from './counters.ts';
import { cutDrawing } from './cut.ts';
import type { VerticalDrawing } from './drawing.ts';
import { blocksDrawing } from './blocks.ts';
import { VERTICAL, verticalPlace } from './geometry.ts';
import { linesDrawing } from './lines.ts';
import { paperDrawing } from './paper.ts';
import { plainDrawing } from './plain.ts';
import { SIDE_BOXES, SPEED_PARAM, laneVars } from './sides.ts';
import { slabsDrawing } from './slabs.ts';

export function known(children: StyleNode[]): StyleNode[] {
  return [
    {
      type: 'group',
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children,
    },
  ];
}

/** How a picture of a player shakes and is framed on a miss (`playerPicture`). */
export const missKeyframes = (on: string) =>
  ({
    shake: {
      '20%': { rotate: `${on} ? -8 : 0` },
      '50%': { rotate: `${on} ? 6 : 0` },
      '80%': { rotate: `${on} ? -3 : 0` },
    },
    hurt: { '0%': { opacity: `${on} ? 1 : 0` }, '100%': { opacity: 0 } },
  }) as const;

const MISS_KEYFRAMES = missKeyframes('var(--shake)');

function songStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  return setManifest(
    tokens,
    'mapInfo',
    {
      description: drawing.describes.mapInfo,
      ...verticalPlace(drawing.boxes.mapInfo),
      params: [
        ACCENT_PARAM,
        { key: 'stars', kind: 'boolean', label: 'Star rating', default: true },
        { key: 'difficulty', kind: 'boolean', label: 'Difficulty name', default: true },
      ],
      root: known(drawing.song(tokens)),
    },
    { ...VERTICAL, edge: tokens.variants?.vertical?.edges?.mapInfo },
  );
}

function playerStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  return setManifest(
    tokens,
    'playerInfo',
    {
      description: drawing.describes.playerInfo,
      ...verticalPlace(drawing.boxes.playerInfo),
      params: [
        { key: 'avatar', kind: 'boolean', label: 'Profile picture', default: true },
        { key: 'name', kind: 'boolean', label: 'Name', default: true },
        { key: 'ranks', kind: 'boolean', label: 'Global rank', default: true },
        SHOW_MODS_PARAM,
        { key: 'shake', kind: 'boolean', label: 'Shake on a miss', default: true },
        ...(drawing.playerParams ?? []),
      ],
      keyframes: MISS_KEYFRAMES,
      vars: { ...drawing.playerVars },
      root: known(drawing.player(tokens)),
    },
    { ...VERTICAL, edge: tokens.variants?.vertical?.edges?.playerInfo },
  );
}

const gemParams = (drawing: VerticalDrawing): StyleParam[] =>
  drawing.gems === true ? [GEM_FACETS_PARAM] : [];

/** What tells the second number from the first where its name is not written. */
const SLASH = "{var(--labels) ? '' : '/ '}";

const labelsParam = (help: string, enabledIf: string): StyleParam => ({
  key: 'labels',
  kind: 'boolean',
  label: 'Labels',
  default: false,
  help,
  enabledIf,
});

function comboStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  const { pop, comboMark } = tokens.counters;
  const second = 'var(--max) and (combo.max ?? 0) > combo';
  // A number alone is larger: popping as far as ever, four digits of it would leave the plate.
  const held = (pop.scale * drawing.comboFigures.size) / aloneSize(drawing.comboFigures);
  const popped = `combo >= 1000 and not (${second}) ? ${held} : ${pop.scale}`;
  return setManifest(
    tokens,
    'combo',
    {
      description: drawing.describes.combo,
      ...verticalPlace(drawing.boxes.combo),
      params: [
        { key: 'max', kind: 'boolean', label: 'Highest combo', default: true },
        labelsParam('Writes BEST before the highest combo.', 'var(--max)'),
      ],
      keyframes: {
        pop: { '0%': { scale: popped }, '100%': { scale: 1 } },
        ...breakKeyframes(tokens),
        ...drawing.comboKeyframes,
      },
      root: known(
        drawing.counter(tokens, {
          side: 'left',
          value: '{thousands(combo)}',
          flash: { keyframes: 'break', ...BREAK_FLASH },
          pop: {
            keyframes: 'pop',
            on: 'combo.increase',
            duration: `${pop.duration}ms`,
            easing: pop.easing,
          },
          unit: comboMark,
          second,
          label: 'best',
          secondValue: `${SLASH}{thousands(combo.max ?? 0)}${comboMark}`,
        }),
      ),
    },
    VERTICAL,
  );
}

function ppStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  return setManifest(
    tokens,
    'pp',
    {
      description: drawing.describes.pp,
      ...verticalPlace(drawing.boxes.pp),
      params: [
        { key: 'fc', kind: 'boolean', label: 'Full combo pp', default: true },
        labelsParam('Writes IF FC before the full combo pp.', 'var(--fc)'),
        ...gemParams(drawing),
      ],
      vars: { now: PP_GLIDE, fcNow: 'transition(pp.fcNow, 400ms, out-quint)' },
      root: known(
        drawing.counter(tokens, {
          side: 'right',
          value: "{var(--now) == null ? '—' : thousands(var(--now))}",
          unit: tokens.units.pp,
          second: 'var(--fc) and var(--fcNow) != null',
          label: 'if FC',
          secondValue: `${SLASH}{thousands(var(--fcNow) ?? 0)}${tokens.units.pp}`,
        }),
      ),
    },
    VERTICAL,
  );
}

const PROGRESS_PARAM: StyleParam = {
  key: 'progress',
  kind: 'boolean',
  label: 'Progress bar',
  default: true,
  help: 'The bar under the place: how near the next one is.',
};

function rankStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  return setManifest(
    tokens,
    'leaderboard',
    {
      description: drawing.describes.leaderboard,
      ...verticalPlace(drawing.boxes.leaderboard),
      params: [...gemParams(drawing), ORDER_PARAM, SIZE_PARAM, PROGRESS_PARAM],
      follow: { rows: 3, anchor: 'bottom', duration: 400 },
      vars: {
        byPp: BOARD_VARS.byPp,
        glide: PP_GLIDE,
        you: 'var(--byPp) ? var(--glide) : score',
        // The break before a play whose place is not known.
        apart: 'follow.gap.slot == null ? 0 : follow.liveSlot - follow.gap.slot',
      },
      root: boardRoot(drawing.rank(tokens)),
    },
    { id: 'vertical', name: 'Rank strip' },
  );
}

function accuracyStyles(tokens: SetTokens, { accuracy }: VerticalDrawing): StylePackManifest[] {
  if (accuracy === undefined) return [];
  const style = setManifest(
    tokens,
    'accuracy',
    {
      description: accuracy.describes,
      ...verticalPlace(accuracy.box),
      params: [{ key: 'grade', kind: 'boolean', label: 'Grade', default: true }],
      root: known(accuracy.draw(tokens)),
    },
    VERTICAL,
  );
  return [style];
}

/** The elements a vertical layout draws as the horizontal look does, with edges of their own. */
function edgedStyles(tokens: SetTokens): StylePackManifest[] {
  const drawn = { health: healthSet, accuracy: accuracySet, strainGraph: strainGraphSet };
  return (['health', 'accuracy', 'strainGraph'] as const).flatMap((type) => {
    const edge = tokens.edges?.[type];
    return edge === undefined ? [] : [drawn[type](tokens, { ...VERTICAL, edge })];
  });
}

function countsStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  return setManifest(
    tokens,
    'judgements',
    {
      description: 'The 100s, 50s, misses and slider breaks so far, one under the other.',
      ...verticalPlace(SIDE_BOXES.judgements),
      root: known(drawing.counts(tokens)),
    },
    VERTICAL,
  );
}

function keysStyle(tokens: SetTokens, drawing: VerticalDrawing): StylePackManifest {
  return setManifest(
    tokens,
    'keys',
    {
      description: 'A lane for each key the play uses, its presses rising from the key.',
      ...verticalPlace(SIDE_BOXES.keys),
      params: [SPEED_PARAM],
      vars: laneVars(drawing.lanes),
      root: drawing.keys(tokens),
    },
    VERTICAL,
  );
}

function drawingOf({ shape }: VerticalTokens): VerticalDrawing {
  switch (shape.kind) {
    case 'plain':
      return plainDrawing(shape);
    case 'blocks':
      return blocksDrawing(shape);
    case 'lines':
      return linesDrawing(shape);
    case 'slabs':
      return slabsDrawing(shape);
    case 'paper':
      return paperDrawing(shape);
    case 'bracket':
      return bracketDrawing(shape);
    case 'cut':
      return cutDrawing(shape);
  }
}

export function verticalManifests(
  tokens: SetTokens,
  vertical: VerticalTokens,
): StylePackManifest[] {
  const drawing = drawingOf(vertical);
  return [
    ...[songStyle, playerStyle, comboStyle, ppStyle, rankStyle, countsStyle, keysStyle].map(
      (style) => style(tokens, drawing),
    ),
    ...accuracyStyles(tokens, drawing),
    ...edgedStyles(tokens),
    verticalHitErrorSet(tokens),
  ];
}
