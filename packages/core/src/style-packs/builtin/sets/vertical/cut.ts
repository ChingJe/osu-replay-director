import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import {
  CUT_COLOURS,
  CUT_INSET,
  CUT_ON_ACCENT,
  CUT_STROKE,
  cutEdge,
  cutPlate,
  cutPoints,
  diamondMark,
} from '../../cut-draw.ts';
import {
  faceTone,
  gemFaces,
  gemInk,
  gemOr,
  gemSetting,
  gemStone,
  insetCut,
  onGem,
  settingStroke,
  whenFlat,
  whenGem,
} from '../../gem-draw.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalCut } from '../variant-token-types.ts';
import { WHILE_FLASHING } from '../counters.ts';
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
  DIFFICULTY_SHOWN,
  MODS_SHOWN,
  STARS_SHOWN,
  globalRank,
  playerMods,
  playerName,
  playerPicture,
  songDifficulty,
  songStars,
  songTitle,
  starsRoom,
} from './top-parts.ts';
import { MODS_IN_LINE, aloneName, nameRow, playerFitVars } from './player-fit.ts';

const BOXES = {
  mapInfo: { x: 72, y: 236, width: 394, height: 132 },
  playerInfo: { x: 468, y: 230, width: 540, height: 144 },
  combo: { x: 200, y: 1324, width: 335, height: 182 },
  pp: { x: 545, y: 1324, width: 335, height: 182 },
  leaderboard: { x: 464, y: 1514, width: 416, height: 76 },
} as const satisfies VerticalBoxes;

const ROWS = { width: 394, height: 50, second: 82, margin: 16 } as const;

function rowPlate(id: string, shape: VerticalCut, side: 'left' | 'right', y: number): StyleNode[] {
  const { width, height } = ROWS;
  return [
    cutPlate(id, {
      y,
      width,
      height,
      cut: shape.cut,
      corners: side === 'left' ? 'tl bl' : 'tr br',
      fill: 'theme.surface',
    }),
    ...(side === 'left' ? [cutEdge(`${id}-edge`, { y, cut: shape.cut })] : []),
  ];
}

function song(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { margin, second, height } = ROWS;
  const room = ROWS.width - 2 * margin;
  const star = { side: 26, numberX: 33, size: 31, gap: 10 } as const;
  const starsWidth = `(${STARS_SHOWN} ? ${star.numberX + star.gap} + ${starsRoom(tokens, star.size, 0.5)} : 0)`;
  const baseline = second + 36;
  return [
    ...rowPlate('title-plate', shape, 'left', 0),
    songTitle(tokens, { x: margin, y: 38, size: 37, weight: 700, room, floor: 0.76 }),
    {
      type: 'group',
      id: 'line',
      visible: `(${STARS_SHOWN}) or (${DIFFICULTY_SHOWN})`,
      children: [
        ...rowPlate('line-plate', shape, 'left', second),
        {
          type: 'group',
          id: 'line-row',
          x: margin,
          height,
          layout: { direction: 'row', gap: star.gap },
          children: [
            {
              type: 'group',
              id: 'rating',
              visible: STARS_SHOWN,
              hug: true,
              children: [
                ...diamondMark('star', {
                  side: star.side,
                  fill: 'var(--accent)',
                  ring: 'theme.surface',
                  y: second + (height - star.side) / 2,
                }),
                songStars(tokens, { x: star.numberX, y: baseline, size: star.size }),
              ],
            },
            songDifficulty(tokens, {
              x: 0,
              y: baseline,
              size: 30,
              weight: 500,
              colour: CUT_COLOURS.light,
              room: `${room} - ${starsWidth}`,
              floor: 0.93,
              bare: true,
            }),
          ],
        },
      ],
    },
  ];
}

const FRAME = { x: 6, y: 6, side: 132, pad: 6, cut: 18 } as const;
const MOD = { width: 52, height: 36, gap: 4 } as const;
const PLAYER_SPEED = { lead: 6, width: 79 } as const;
const NAME = { y: 38, size: 37 } as const;
const LINE_GAP = 16;
const GLOBE = { radius: 11.5, line: 4, gap: 8 } as const;
const RANK_SIZE = 31;
const PLAYER_ROOM = ROWS.width - 2 * ROWS.margin;
const PLAYER_VARS = playerFitVars({
  mods: { ...MOD, speed: PLAYER_SPEED.lead + PLAYER_SPEED.width, size: 28 },
  fits: (rank) =>
    `(var(--modsWidth) + ${LINE_GAP + 2 * GLOBE.radius + GLOBE.gap} + ${rank.width(RANK_SIZE)}) * var(--fit) <= ${PLAYER_ROOM}`,
  rankSize: RANK_SIZE,
  name: { room: `${PLAYER_ROOM}`, gap: LINE_GAP, size: NAME.size },
});

function player(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { x, y, side, pad, cut } = FRAME;
  const { width, height, second, margin } = ROWS;
  const room = width - 2 * margin;
  const top = BOXES.mapInfo.y - BOXES.playerInfo.y;
  const rank = 'var(--ranks) and player.globalRank != null';
  const mods = playerMods(tokens, {
    filled: true,
    ...MOD,
    speed: PLAYER_SPEED,
    size: 28,
    weight: 700,
    ink: CUT_COLOURS.light,
    plate: cutPlate('mod-plate', {
      width: MOD.width,
      height: MOD.height,
      cut: 9,
      fill: CUT_COLOURS.raised,
    }),
  });
  const name = playerName(tokens, {
    x: width - margin,
    y: NAME.y,
    align: 'right',
    size: NAME.size,
    weight: 700,
    room,
  });
  return [
    {
      type: 'group',
      id: 'frame-group',
      visible: 'var(--avatar)',
      children: [
        cutPlate('frame', { x, y, width: side, height: side, cut, fill: 'theme.surface' }),
      ],
    },
    playerPicture(tokens, {
      x: x + pad,
      y: y + pad,
      side: side - 2 * pad,
      radius: 0,
      initial: { size: 62, weight: 800 },
      edge: 6,
    }),
    { ...cutEdge('frame-edge', { x, y, cut }), visible: 'var(--avatar)' },
    {
      type: 'group',
      id: 'texts',
      x: BOXES.playerInfo.width - width,
      y: top,
      children: [
        {
          type: 'group',
          id: 'name-part',
          visible: '(var(--name) and player.name != null) or var(--modsUp)',
          children: [
            ...rowPlate('name-plate', shape, 'right', 0),
            aloneName(name),
            nameRow({
              mods,
              name,
              gap: LINE_GAP,
              baseline: NAME.y,
              size: NAME.size,
              modsHeight: MOD.height,
              x: margin,
              width: room,
              room: `${room}`,
              align: 'end',
            }),
          ],
        },
        {
          type: 'group',
          id: 'line-part',
          visible: `(${MODS_SHOWN}) or (${rank})`,
          children: [
            ...rowPlate('line-plate', shape, 'right', second),
            fittedRow({
              id: 'line',
              fitId: 'line-fit',
              x: margin,
              y: second + (height - MOD.height) / 2,
              width: room,
              height: MOD.height,
              room,
              gap: LINE_GAP,
              align: 'end',
              keeps: '50%',
              children: [
                { ...mods, visible: MODS_IN_LINE },
                globalRank(tokens, {
                  height: MOD.height,
                  y: 29,
                  size: RANK_SIZE,
                  globe: GLOBE,
                }),
              ],
            }),
          ],
        },
      ],
    },
  ];
}

const FOOT = 52;

/** How far the pp's stone stands inside the edge of its setting, and over its foot. */
const PP_STONE = { gap: 6, footGap: 3, figuresRoom: 281 } as const;

/** The pp's gem: a stone in the accent over the foot that holds the second number. */
function ppStone(cut: number, width: number, height: number, footed: string): StyleNode[] {
  const { gap, footGap } = PP_STONE;
  const setting = {
    x0: CUT_INSET,
    y0: CUT_INSET,
    x1: width - CUT_INSET,
    y1: height - CUT_INSET,
    cut: { tr: cut, br: cut },
  };
  const inner = insetCut(cut, gap);
  const stone = {
    x0: gap,
    y0: gap,
    x1: width - gap,
    y1: `(${footed}) ? ${height - FOOT - footGap} : ${height - gap}`,
    cut: { tr: inner, br: `(${footed}) ? 0 : ${inner}` },
  };
  const sizes = { bright: 56, top: 5, bottom: 7, left: 10, lower: 30, right: 14, dark: 40 };
  return [
    gemSetting('gem-setting', setting, 'theme.accent'),
    ...gemStone('gem', stone, 'theme.accent', sizes),
  ];
}

/** The foot under the stone, inside the setting. */
function stoneFoot(cut: number, width: number, height: number): (number | string)[][] {
  const { gap, footGap } = PP_STONE;
  const top = height - FOOT + footGap;
  const inner = insetCut(cut, gap);
  return [
    [gap, top],
    [width - gap, top],
    [width - gap, height - gap - inner],
    [width - gap - inner, height - gap],
    [gap, height - gap],
  ];
}

const COMBO_FIGURES = { size: 96, fits: 100 } as const;
const PP_FIGURES = { size: 92, fits: 92 } as const;

function counter(tokens: SetTokens, shape: VerticalCut, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const { counterCut: cut } = shape;
  const corners = spec.side === 'left' ? 'tl bl' : 'tr br';
  const { value, unit } = counterNumber(tokens, spec, {
    y: [101, 125],
    ...(spec.side === 'left' ? COMBO_FIGURES : PP_FIGURES),
    unitSize: 36,
    digits: 'end',
  });
  const isPp = spec.side === 'right';
  // The combo's plate flashes in the colour of a break.
  const written = (node: StyleNode): StyleNode =>
    isPp ? onGem(node, 'theme.accent') : onChip(node, WHILE_FLASHING);
  const second = counterSecond(tokens, spec, { y: height - 15, size: 34, labelSize: 28 });
  const footTop = height - FOOT;
  const foot = cutPoints(width, height, cut, corners, CUT_INSET).filter(
    ([, y]) => typeof y === 'number' && y > footTop,
  );
  const plate: StyleNode = {
    ...cutPlate('plate', { width, height, cut, corners, fill: 'theme.surface' }),
    ...(spec.flash === undefined ? {} : { animations: [spec.flash] }),
  };
  const footPlate: StyleNode = {
    type: 'polygon',
    id: 'foot',
    visible: spec.second,
    points: [[CUT_INSET, footTop], [width - CUT_INSET, footTop], ...foot],
    fill: CUT_COLOURS.raised,
    stroke: { width: CUT_STROKE, colour: CUT_COLOURS.outline, join: 'miter' },
  };
  return [
    ...(isPp
      ? [
          whenFlat(plate),
          ...ppStone(cut, width, height, spec.second).map(whenGem),
          whenFlat(footPlate),
          whenGem({ ...footPlate, id: 'stone-foot', points: stoneFoot(cut, width, height) }),
        ]
      : [plate, footPlate, cutEdge('plate-edge', { cut })]),
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: ['50%', '40%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width,
          height,
          room: isPp ? gemOr(PP_STONE.figuresRoom, width - 20) : width - 20,
          gap: 4,
          align: 'center',
          keeps: '40%',
          children: [written(value), written(unit)],
        }),
      ],
    },
    {
      ...fittedRow({
        id: 'second-line',
        fitId: 'second-fit',
        width,
        height,
        room: width - 2 * cut - 8,
        gap: 10,
        align: 'center',
        keeps: '85%',
        children: [onChip(second.label), onChip({ ...second.value, colour: CUT_COLOURS.light })],
      }),
      visible: spec.second,
    },
  ];
}

/** The accent part of the place: its right edge runs from `top` at the top to `bottom`. */
const PLACE = { top: 134, bottom: 114 } as const;

/** The place's gem: the same slanted part, set in a thin line, with faces of its own at the right. */
function placeStone(cut: number, height: number): StyleNode[] {
  const slope = (PLACE.top - PLACE.bottom) / height;
  const tenths = (value: number): number => Math.round(value * 10) / 10;
  /** The stone's right edge at `y`, `gap` px inside the slanted edge of the plate. */
  const edge = (y: number, gap: number): number =>
    tenths(PLACE.top - slope * y - gap * Math.hypot(1, slope));
  const slanted = (gap: number) => ({
    x0: gap,
    y0: gap,
    x1: edge(gap, gap),
    y1: height - gap,
    bottom: edge(height - gap, gap),
    cut: insetCut(cut, gap),
  });
  const points = (part: ReturnType<typeof slanted>): number[][] => [
    [part.x0, part.y0 + part.cut],
    [part.x0 + part.cut, part.y0],
    [part.x1, part.y0],
    [part.bottom, part.y1],
    [part.x0, part.y1],
  ];
  const gap = 6;
  const stone = slanted(gap);
  const { x0, y0, x1, y1, bottom: foot } = stone;
  const box = { x0, y0, x1, y1, cut: { tl: stone.cut } };
  const sizes = { bright: 26, top: 3, bottom: 5, left: 6, lower: 14, right: 8, dark: 16 };
  const face = (id: string, at: number[][], fill: string): StyleNode => ({
    type: 'polygon',
    id,
    points: at,
    fill,
  });
  return [
    {
      ...face('place-setting', points(slanted(2.75)), 'theme.surfaceSolid'),
      stroke: settingStroke('theme.accent'),
    },
    face('place-table', points(stone), 'theme.accent'),
    face(
      'place-top',
      [
        [x0 + sizes.bright, y0],
        [x1, y0],
        [edge(y0 + sizes.top, gap), y0 + sizes.top],
        [x0 + sizes.bright - sizes.top, y0 + sizes.top],
      ],
      faceTone('theme.accent', 'top'),
    ),
    face(
      'place-bottom',
      [
        [x0, y1],
        [foot, y1],
        [edge(y1 - sizes.bottom, gap), y1 - sizes.bottom],
        [x0, y1 - sizes.bottom],
      ],
      faceTone('theme.accent', 'bottom'),
    ),
    gemFaces.left('place-left', box, 'theme.accent', sizes),
    face(
      'place-right',
      [
        [x1, y0],
        [foot, y1],
        [foot - sizes.right, y1],
        [x1 - sizes.right, y0],
      ],
      // The edge leans, so the face looks a little below the right.
      faceTone('theme.accent', [y1 - y0, x1 - foot]),
    ),
    gemFaces.bright('place-bright', box, 'theme.accent', sizes.bright),
    gemFaces.lower('place-lower', box, 'theme.accent', sizes.lower),
    face(
      'place-dark',
      [
        [edge(y1 - sizes.dark, gap), y1 - sizes.dark],
        [foot, y1],
        [foot - sizes.dark, y1],
      ],
      faceTone('theme.accent', 'lowerRight'),
    ),
  ];
}

function rank(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const { cut } = shape;
  const baseline = 31;
  const bar = { x: 134, y: 66, height: 5 } as const;
  const gap = gapTexts(tokens, { y: baseline, size: 32, unitSize: 28 });
  return [
    cutPlate('plate', { width, height, cut, fill: 'theme.surface' }),
    rankFlash({ type: 'polygon', points: cutPoints(width, height, cut), fill: 'theme.accent' }),
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      clip: true,
      children: [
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
                  { x: 146, y: baseline - 19, width: 20, height: 17 },
                  'theme.accent',
                ),
                {
                  type: 'group',
                  id: 'gap-fit',
                  x: 174,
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
                x: 144,
                y: 60,
                align: 'left',
                size: 28,
                weight: 500,
                room: width - 144 - 18,
              }),
              colour: CUT_COLOURS.light,
            },
          ],
          4,
        ),
        whenFlat({
          type: 'polygon',
          id: 'place-facet',
          points: [
            [0, cut],
            [cut, 0],
            [PLACE.top, 0],
            [PLACE.bottom, height],
            [0, height],
          ],
          fill: 'theme.accent',
        }),
        ...placeStone(cut, height).map(whenGem),
        onChip(
          ownPlace(tokens, {
            // The faces of the stone take room at the right.
            x: gemOr(60, 62),
            y: 54,
            align: 'center',
            size: 46,
            weight: 700,
            colour: gemOr(gemInk('theme.accent'), CUT_ON_ACCENT),
            room: gemOr(88, 104),
          }),
        ),
      ],
    },
    ...rankProgress(
      { x: bar.x, y: bar.y, width: width - bar.x - 24, height: bar.height },
      CUT_COLOURS.raised,
    ),
  ];
}

function counts(tokens: SetTokens, shape: VerticalCut): StyleNode[] {
  const { width, height } = SIDE;
  const { cut } = shape;
  const cell = height / COUNTS.length;
  return [
    cutPlate('plate', { width, height, cut, fill: 'theme.surface' }),
    cutEdge('plate-edge', { cut }),
    ...COUNTS.flatMap((count, index): StyleNode[] => {
      const y = index * cell;
      return [
        ...(index === 0
          ? []
          : [
              {
                type: 'rect',
                id: `${count.id}-line`,
                x: 14,
                y,
                width: width - 28,
                height: CUT_STROKE,
                fill: CUT_COLOURS.outline,
                opacity: 0.65,
              } satisfies StyleNode,
            ]),
        ...countTexts(tokens, count, {
          x: width / 2,
          label: y + 34,
          value: y + 79,
          size: 50,
          room: width - 10,
        }),
      ];
    }),
  ];
}

const LANES: LaneShape = { top: 0, foot: 4 };

/** The presses are the crystals of the look's strain graph, pointed at both ends. */
function keys(tokens: SetTokens): StyleNode[] {
  const lane = 'var(--lane)';
  const inset = 5;
  return [
    lanes('tracks', [
      cutPlate('track', {
        width: lane,
        height: 'var(--travel)',
        cut: 9,
        corners: 'tl',
        fill: 'theme.surface',
      }),
    ]),
    risingPresses(LANES.top, (press) => {
      const tip = `min(7, ${press.height} / 2)`;
      return [
        {
          type: 'polygon',
          id: 'press-bar',
          points: [
            [inset, tip],
            [`${lane} / 2`, 0],
            [`${lane} - ${inset}`, tip],
            [`${lane} - ${inset}`, `${press.height} - ${tip}`],
            [`${lane} / 2`, press.height],
            [inset, `${press.height} - ${tip}`],
          ],
          fill: `${press.held} ? ${QUIET_ACCENT} : ${CUT_COLOURS.dim}`,
        },
      ];
    }),
    lanes('keys', [
      {
        type: 'group',
        id: 'key',
        y: 'var(--keyTop)',
        children: [
          cutPlate('key-plate', {
            width: lane,
            height: 'var(--keyHeight)',
            cut: 9,
            corners: 'br',
            fill: `${HELD} ? ${QUIET_PLATE} : ${CUT_COLOURS.raised}`,
          }),
        ],
      },
      ...keyName(tokens, { colour: 'theme.text' }).map((node) => onChip(node)),
    ]),
  ];
}

export function cutDrawing(shape: VerticalCut): VerticalDrawing {
  return {
    boxes: BOXES,
    gems: true,
    playerVars: PLAYER_VARS,
    describes: {
      mapInfo:
        'The title of the song on a cut plate, its star rating and the name of the difficulty on another under it.',
      playerInfo:
        'A profile picture in a cut frame, the name, the mods and the global rank on cut plates beside it.',
      combo:
        'The combo on a cut plate, the highest so far on its raised foot while that is higher.',
      pp: 'The pp so far on a cut plate, the pp as a full combo from here on on its raised foot.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it, on a cut plate.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
    counts: (tokens) => counts(tokens, shape),
    lanes: LANES,
    keys,
  };
}
