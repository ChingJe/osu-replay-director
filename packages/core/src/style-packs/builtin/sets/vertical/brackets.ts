import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { brackets } from '../../bracket-draw.ts';
import { MARK_EDGE, edged, insetBrackets } from '../../edge-draw.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalBracket } from '../variant-token-types.ts';
import { counterNumber, counterSecond } from './counters.ts';
import type { VerticalCounter, VerticalDrawing } from './drawing.ts';
import { fittedRow } from './geometry.ts';
import type { VerticalBoxes } from './geometry.ts';
import {
  GAP_KNOWN,
  gapTexts,
  nextRow,
  ownPlace,
  rankArrow,
  rankFlash,
  rankProgress,
  overBar,
  withBar,
  rivalName,
} from './rank-parts.ts';
import {
  COUNTS,
  HELD,
  QUIET_ACCENT,
  QUIET_PLATE,
  SIDE,
  countTexts,
  keyName,
  lanes,
  risingPresses,
} from './sides.ts';
import type { LaneShape } from './sides.ts';
import {
  STARS_SHOWN,
  globalRank,
  playerMods,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songStars,
  songTitle,
  starsRoom,
} from './top-parts.ts';
import { MODS_IN_LINE, aloneName, nameRow, playerFitVars } from './player-fit.ts';

const BOXES = {
  mapInfo: { x: 72, y: 240, width: 410, height: 120 },
  playerInfo: { x: 486, y: 230, width: 532, height: 140 },
  combo: { x: 200, y: 1324, width: 335, height: 182 },
  pp: { x: 545, y: 1324, width: 335, height: 182 },
  leaderboard: { x: 472, y: 1514, width: 408, height: 76 },
} as const satisfies VerticalBoxes;

function frame(shape: VerticalBracket, box: { width: number; height: number }): StyleNode[] {
  const { arm, stroke, edge } = shape;
  return edged(insetBrackets('frame', { width: box.width, height: box.height, arm, stroke }), edge);
}

function song(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { width } = BOXES.mapInfo;
  const margin = 20;
  const room = width - 2 * margin;
  const star = { radius: 14, numberX: 30, size: 28, gap: 6 } as const;
  const starsWidth = `(${STARS_SHOWN} ? ${star.numberX + star.gap} + ${starsRoom(tokens, star.size, 0.6)} : 0)`;
  const baseline = 95;
  return [
    ...frame(shape, BOXES.mapInfo),
    ...[
      songTitle(tokens, { x: margin, y: 52, size: 42, weight: 700, room, floor: 0.68 }),
      {
        type: 'group',
        id: 'rating',
        visible: STARS_SHOWN,
        x: margin,
        children: [
          songStar(star.radius, baseline - 11, star.radius, 'var(--accent)'),
          songStars(tokens, { x: star.numberX, y: baseline, size: star.size }),
        ],
      } satisfies StyleNode,
      songDifficulty(tokens, {
        x: `${margin} + ${starsWidth}`,
        y: baseline,
        size: 30,
        weight: 500,
        colour: 'theme.text',
        room: `${room} - ${starsWidth}`,
        floor: 0.87,
        bare: true,
      }),
    ].flatMap((node) => edged(node, shape.edge)),
  ];
}

/** The brackets round the picture; the picture turns inside them when it shakes. */
const PICTURE = { x: 402, y: 10, frame: 120, reach: 8 } as const;
/** A mod and its brackets, which leave its letters 8 px or more. */
const MOD = { width: 52, height: 42, gap: 4 } as const;
const PLAYER_SPEED = { lead: 6, width: 92 } as const;
const LINE_GAP = 10;
const GLOBE = { radius: 10.5, line: 4, gap: 6 } as const;
const RANK_SIZE = 29;
/** Where the player's texts end: left of the picture, or the frame's right side without one. */
const PLAYER_RIGHT = `(var(--avatar) ? ${PICTURE.x - 12} : ${PICTURE.x + PICTURE.frame})`;
const PLAYER_VARS = playerFitVars({
  mods: { ...MOD, speed: PLAYER_SPEED.lead + PLAYER_SPEED.width, size: 28 },
  fits: (rank) =>
    `(var(--modsWidth) + ${LINE_GAP + 2 * GLOBE.radius + GLOBE.gap} + ${rank.width(RANK_SIZE)}) * var(--fit) <= ${PLAYER_RIGHT} - 6`,
  rankSize: RANK_SIZE,
  name: { room: `${PLAYER_RIGHT} - 4`, gap: LINE_GAP, size: 40 },
});

function player(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { stroke, edge } = shape;
  const { x, y, reach } = PICTURE;
  const side = PICTURE.frame - 2 * reach;
  const right = PLAYER_RIGHT;
  const mods = playerMods(tokens, {
    ...MOD,
    speed: PLAYER_SPEED,
    size: 28,
    weight: 700,
    ink: 'theme.accent',
    plate: {
      type: 'group',
      children: [brackets('mod-frame', { ...MOD, arm: 8, stroke: 2 })],
    },
  });
  const name = playerName(tokens, {
    x: right,
    y: y + 46,
    align: 'right',
    size: 40,
    weight: 700,
    room: `(${right} - 4)`,
  });
  const line = fittedRow({
    id: 'line',
    fitId: 'line-fit',
    y: y + 65,
    width: x + PICTURE.frame,
    height: MOD.height,
    room: `${right} - 6`,
    gap: LINE_GAP,
    align: 'end',
    keeps: '50%',
    children: [
      { ...mods, visible: MODS_IN_LINE },
      globalRank(tokens, {
        height: MOD.height,
        y: 32,
        size: RANK_SIZE,
        globe: GLOBE,
        room: MARK_EDGE,
      }),
    ],
  });
  return [
    playerPicture(tokens, {
      x: x + reach,
      y: y + reach,
      side,
      radius: 0,
      initial: { size: 58, weight: 700 },
      edge: 6,
    }),
    {
      type: 'group',
      id: 'picture-frame',
      visible: 'var(--avatar)',
      children: edged(
        insetBrackets('picture-brackets', {
          x,
          y,
          width: PICTURE.frame,
          height: PICTURE.frame,
          arm: 30,
          stroke: stroke + 1,
        }),
        edge,
      ),
    },
    ...edged(aloneName(name), edge),
    ...edged(
      nameRow({
        mods,
        name,
        gap: LINE_GAP,
        baseline: y + 46,
        size: 40,
        modsHeight: MOD.height,
        x: 4,
        width: `${right} - 4`,
        room: `(${right} - 4)`,
        align: 'end',
      }),
      edge,
    ),
    {
      type: 'group',
      id: 'line-place',
      x: `${right} - ${x + PICTURE.frame}`,
      children: edged(line, edge),
    },
  ];
}

const COMBO_FIGURES = { size: 86, fits: 93 } as const;
const PP_FIGURES = { size: 86, fits: 86 } as const;

function counter(tokens: SetTokens, shape: VerticalBracket, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const margin = 16;
  const room = width - 2 * margin;
  const at = {
    x: margin,
    width: room,
    height,
    room,
    ...(spec.side === 'left' ? {} : { align: 'end' as const }),
  } as const;
  const { value, unit } = counterNumber(tokens, spec, {
    y: [104, 122],
    ...(spec.side === 'left' ? COMBO_FIGURES : PP_FIGURES),
    unitSize: 32,
  });
  const second = counterSecond(tokens, spec, { y: 157, size: 34, labelSize: 28 });
  return [
    ...frame(shape, BOXES.combo),
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: [spec.side === 'left' ? 0 : '100%', '50%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: edged(
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          ...at,
          gap: 4,
          keeps: '50%',
          children: [value, unit],
        }),
        shape.edge,
      ),
    },
    ...edged(
      {
        ...fittedRow({
          id: 'second-line',
          fitId: 'second-fit',
          ...at,
          gap: 12,
          keeps: '85%',
          children: [second.label, { ...second.value, colour: 'theme.text' }],
        }),
        visible: spec.second,
      },
      shape.edge,
    ),
  ];
}

const SCALE = { x: 18, ticks: 31, every: 10, long: 6, short: 3, base: 71, band: 4 } as const;

function rank(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const { edge } = shape;
  const long = width - 2 * SCALE.x;
  const pitch = (long - 2) / (SCALE.ticks - 1);
  const tick = `(mod(index, ${SCALE.every}) == 0 ? ${SCALE.long} : ${SCALE.short})`;
  const baseline = 28;
  const gap = gapTexts(tokens, { y: baseline, size: 30, unitSize: 28 });
  const ticks = (id: string, by: number, fill: string): StyleNode => ({
    type: 'repeat',
    id,
    count: SCALE.ticks,
    max: SCALE.ticks,
    item: {
      type: 'rect',
      id: `${id}-tick`,
      x: `${SCALE.x - by} + index * ${pitch}`,
      y: `${SCALE.base - by} - ${tick}`,
      width: 2 + 2 * by,
      height: `${tick} + ${by}`,
      fill,
      ...(by > 0 ? { outlineEdge: { auto: true } } : {}),
    },
  });
  return [
    rankFlash({ type: 'rect', width, height, fill: 'theme.accent' }, 0.4),
    ...frame(shape, BOXES.leaderboard),
    {
      type: 'group',
      id: 'strip',
      width,
      height: overBar(SCALE.base - SCALE.long, 6),
      clip: true,
      children: [
        ownPlace(tokens, {
          x: SCALE.x,
          y: overBar(45, 6),
          size: 42,
          weight: 700,
          colour: 'theme.accent',
          room: 112,
        }),
        nextRow(
          height,
          [
            {
              type: 'group',
              id: 'gap-part',
              visible: GAP_KNOWN,
              children: [
                rankArrow(
                  tokens,
                  { x: 142, y: baseline - 19, width: 20, height: 17 },
                  'theme.accent',
                ),
                {
                  type: 'group',
                  id: 'gap-fit',
                  x: 172,
                  height,
                  hug: true,
                  fitWidth: 222,
                  origin: [0, '30%'],
                  layout: { direction: 'row', gap: 2 },
                  children: [gap.value, gap.unit],
                },
              ],
            },
            {
              ...rivalName(tokens, {
                x: 142,
                y: 56,
                align: 'left',
                size: 28,
                weight: 600,
                room: width - 142 - SCALE.x,
              }),
              colour: 'theme.text',
            },
          ],
          6,
        ),
      ].flatMap((node) => edged(node, edge)),
    },
    withBar(ticks('ticks-edge', 1, edge)),
    withBar(ticks('ticks', 0, 'theme.muted')),
    ...rankProgress(
      { x: SCALE.x, y: SCALE.base, width: long, height: SCALE.band },
      `alpha(${edge}, 0.75)`,
    ),
  ];
}

function counts(tokens: SetTokens, shape: VerticalBracket): StyleNode[] {
  const { width, height } = SIDE;
  const top = 8;
  const cell = (height - 2 * top) / COUNTS.length;
  return [
    ...frame(shape, SIDE),
    ...COUNTS.flatMap((count, index): StyleNode[] => {
      const y = top + index * cell;
      return countTexts(tokens, count, {
        x: width / 2,
        label: y + 29,
        value: y + 73,
        size: 46,
        // The last number stands beside the arms of the lower brackets.
        room: index === COUNTS.length - 1 ? width - 28 : width - 16,
      }).flatMap((node) => edged(node, shape.edge));
    }),
  ];
}

/** Keys high enough that their names stand 8 px or more from their brackets. */
const LANES: LaneShape = { top: 4, foot: 8, key: { height: 40, tall: 61 } };

/** The line of the look's keys stood up: a tick where a press begins, and under it how long it is. */
function keys(tokens: SetTokens, { edge }: VerticalBracket): StyleNode[] {
  const lane = 'var(--lane)';
  const thin = 10;
  const rest = `mix(theme.accent, ${edge}, 0.6)`;
  const fill = (held: string): string => `${held} ? ${QUIET_ACCENT} : ${rest}`;
  return [
    lanes('tracks', [
      {
        type: 'rect',
        id: 'track',
        x: `${lane} / 2 - 1`,
        y: LANES.top,
        width: 2,
        height: 'var(--travel)',
        fill: 'alpha(theme.accent, 0.32)',
      },
    ]),
    risingPresses(LANES.top, (press) => [
      {
        type: 'rect',
        id: 'press-edge',
        x: `(${lane} - ${thin}) / 2 - 2`,
        width: thin + 4,
        height: press.height,
        fill: edge,
        outlineEdge: { auto: true },
      },
      {
        type: 'rect',
        id: 'press-bar',
        x: `(${lane} - ${thin}) / 2`,
        width: thin,
        height: press.height,
        fill: fill(press.held),
      },
      {
        type: 'rect',
        id: 'press-tick-edge',
        width: lane,
        height: 7,
        fill: edge,
        outlineEdge: { auto: true },
      },
      {
        type: 'rect',
        id: 'press-tick',
        x: 2,
        y: 2,
        width: `${lane} - 4`,
        height: 3,
        fill: fill(press.held),
      },
    ]),
    lanes('keys', [
      {
        type: 'rect',
        id: 'key',
        y: 'var(--keyTop)',
        width: lane,
        height: 'var(--keyHeight)',
        fill: `${HELD} ? ${QUIET_PLATE} : alpha(${edge}, 0.8)`,
      },
      {
        type: 'group',
        id: 'key-corners',
        visible: `not ${HELD}`,
        children: [
          brackets('key-frame', {
            y: 'var(--keyTop)',
            width: lane,
            height: 'var(--keyHeight)',
            arm: 8,
            stroke: 2,
            colour: QUIET_ACCENT,
          }),
        ],
      },
      ...keyName(tokens, { colour: 'theme.text', size: 26 })
        .map((node) => onChip(node, HELD))
        .flatMap((node) => edged(node, edge)),
    ]),
  ];
}

export function bracketDrawing(shape: VerticalBracket): VerticalDrawing {
  return {
    boxes: BOXES,
    playerVars: PLAYER_VARS,
    describes: {
      mapInfo:
        'The title of the song in brackets, over its star rating and the name of the difficulty.',
      playerInfo:
        'A profile picture in brackets with the name, the mods and the global rank beside it.',
      combo: 'The combo in brackets, the highest so far under it while that is higher.',
      pp: 'The pp so far in brackets, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it, over a scale.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
    counts: (tokens) => counts(tokens, shape),
    lanes: LANES,
    keys: (tokens) => keys(tokens, shape),
  };
}
