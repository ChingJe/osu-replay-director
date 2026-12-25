import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { platePalette, slantedPlate } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalPlain } from '../variant-token-types.ts';
import { counterNumber, counterSecond } from './counters.ts';
import type { VerticalCounter, VerticalDrawing } from './drawing.ts';
import { fittedRow } from './geometry.ts';
import type { VerticalBoxes } from './geometry.ts';
import {
  GAP_KNOWN,
  gapTexts,
  nextRow,
  overBar,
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
  pressBar,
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
import { MARK_EDGE } from '../../edge-draw.ts';
import { MODS_IN_LINE, aloneName, nameRow, playerFitVars } from './player-fit.ts';

const BOXES = {
  mapInfo: { x: 69, y: 240, width: 401, height: 108 },
  playerInfo: { x: 470, y: 230, width: 541, height: 140 },
  combo: { x: 200, y: 1324, width: 335, height: 182 },
  pp: { x: 545, y: 1324, width: 335, height: 182 },
  leaderboard: { x: 464, y: 1514, width: 416, height: 76 },
} as const satisfies VerticalBoxes;

/** Between the texts over the playfield and the sides of their boxes, for the edge round them. */
const EDGE_ROOM = 6;

const STAR = { radius: 14, numberX: 34, size: 32, gap: 10 } as const;

function song(tokens: SetTokens): StyleNode[] {
  const room = BOXES.mapInfo.width - EDGE_ROOM - 4;
  const starsWidth = `(${STARS_SHOWN} ? ${STAR.numberX + STAR.gap} + ${starsRoom(tokens, STAR.size, 0.6)} : 0)`;
  return [
    songTitle(tokens, { x: EDGE_ROOM, y: 46, size: 44, weight: 800, room, floor: 0.68 }),
    {
      type: 'group',
      id: 'line',
      x: EDGE_ROOM,
      height: BOXES.mapInfo.height,
      layout: { direction: 'row', gap: STAR.gap },
      children: [
        {
          type: 'group',
          id: 'rating',
          visible: STARS_SHOWN,
          hug: true,
          children: [
            songStar(STAR.radius, 84, STAR.radius, 'var(--accent)'),
            songStars(tokens, { x: STAR.numberX, y: 95, size: STAR.size }),
          ],
        },
        songDifficulty(tokens, {
          x: 0,
          y: 95,
          size: 29,
          weight: 700,
          colour: tokens.palette.neutral,
          room: `${room} - ${starsWidth}`,
          floor: 0.97,
        }),
      ],
    },
  ];
}

const PICTURE = { x: 12, y: 10, side: 116 } as const;
const MOD = { width: 48, height: 34, gap: 4 } as const;

const PLAYER_WIDTH = BOXES.playerInfo.width - EDGE_ROOM;
/** The room right of the picture, and all of it without one. */
const BESIDE = `(var(--avatar) ? ${PLAYER_WIDTH - PICTURE.x - PICTURE.side - 16} : ${PLAYER_WIDTH - PICTURE.x})`;
const NAME = { y: PICTURE.y + 46, size: 44 } as const;
const LINE_GAP = 18;
const GLOBE = { radius: 11.5, line: 4, gap: 8.5 } as const;
const SPEED = { lead: 6, width: 80 } as const;
const RANK_SIZE = 32;
const PLAYER_VARS = playerFitVars({
  mods: { ...MOD, speed: SPEED.lead + SPEED.width, size: 28 },
  fits: (rank) =>
    `(var(--modsWidth) + ${LINE_GAP + 2 * GLOBE.radius + GLOBE.gap} + ${rank.width(RANK_SIZE)}) * var(--fit) <= ${BESIDE}`,
  rankSize: RANK_SIZE,
  name: { room: BESIDE, gap: LINE_GAP, size: NAME.size },
});

function player(tokens: SetTokens, shape: VerticalPlain): StyleNode[] {
  const width = PLAYER_WIDTH;
  const beside = BESIDE;
  const name = playerName(tokens, {
    x: width,
    y: NAME.y,
    align: 'right',
    size: NAME.size,
    weight: 700,
    room: beside,
  });
  const mods = playerMods(tokens, {
    filled: true,
    ...MOD,
    speed: SPEED,
    size: 28,
    weight: 800,
    plate: {
      type: 'rect',
      width: MOD.width,
      height: MOD.height,
      radius: shape.modRadius,
      fill: platePalette(tokens).raised,
    },
  });
  return [
    playerPicture(tokens, {
      ...PICTURE,
      radius: shape.pictureRadius,
      initial: { size: 62, weight: 900 },
      edge: 6,
    }),
    aloneName(name),
    nameRow({
      mods,
      name,
      gap: LINE_GAP,
      baseline: NAME.y,
      size: NAME.size,
      modsHeight: MOD.height,
      x: `${width} - ${beside}`,
      width: beside,
      room: beside,
      align: 'end',
    }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      y: PICTURE.y + 67,
      width,
      height: MOD.height,
      room: beside,
      gap: LINE_GAP,
      align: 'end',
      keeps: '50%',
      children: [
        { ...mods, visible: MODS_IN_LINE },
        globalRank(tokens, {
          height: MOD.height,
          y: 28,
          size: RANK_SIZE,
          globe: GLOBE,
          room: MARK_EDGE,
        }),
      ],
    }),
  ];
}

const COMBO_FIGURES = { size: 92, fits: 101 } as const;
const PP_FIGURES = { size: 92, fits: 93 } as const;

function counter(tokens: SetTokens, shape: VerticalPlain, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const { value, unit } = counterNumber(tokens, spec, {
    y: [106, 121],
    ...(spec.side === 'left' ? COMBO_FIGURES : PP_FIGURES),
    unitSize: 32,
  });
  const second = counterSecond(tokens, spec, { y: 154, size: 34, labelSize: 28 });
  return [
    slantedPlate(tokens, {
      id: 'plate',
      side: spec.side,
      width,
      height,
      fill: 'theme.surface',
      lean: shape.lean,
    }),
    {
      type: 'rect',
      id: 'rule',
      x: spec.side === 'left' ? shape.lean : 0,
      width: width - shape.lean,
      height: shape.rule,
      fill: 'theme.accent',
    },
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: ['50%', '45%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width,
          height,
          room: 294,
          gap: 4,
          align: 'center',
          keeps: '45%',
          children: [value, unit],
        }),
      ],
    },
    {
      ...fittedRow({
        id: 'second-line',
        fitId: 'second-fit',
        width,
        height,
        room: 290,
        gap: 10,
        align: 'center',
        keeps: '85%',
        children: [second.label, second.value],
      }),
      visible: spec.second,
    },
  ];
}

function rank(tokens: SetTokens, shape: VerticalPlain): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const gap = gapTexts(tokens, { y: 32, size: 32, unitSize: 28 });
  return [
    { type: 'rect', id: 'plate', width, height, fill: 'theme.surface' },
    rankFlash({ type: 'rect', width, height, fill: 'theme.accent' }),
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      clip: true,
      children: [
        ownPlace(tokens, {
          x: 18,
          y: overBar(52, 3),
          size: 48,
          weight: 800,
          colour: 'theme.accent',
          room: 108,
        }),
        {
          type: 'rect',
          id: 'divider',
          visible: 'follow.height > 1',
          x: 136,
          y: overBar(12, 3),
          width: 2,
          height: 48,
          fill: tokens.palette.divider,
        },
        nextRow(
          height,
          [
            {
              type: 'group',
              id: 'gap-part',
              visible: GAP_KNOWN,
              children: [
                rankArrow(tokens, { x: 152, y: 13, width: 20, height: 17 }),
                {
                  type: 'group',
                  id: 'gap-fit',
                  x: 180,
                  height,
                  hug: true,
                  fitWidth: 228,
                  origin: [0, '30%'],
                  layout: { direction: 'row', gap: 2 },
                  children: [gap.value, gap.unit],
                },
              ],
            },
            rivalName(tokens, { x: 152, y: 62, align: 'left', size: 28, weight: 700, room: 256 }),
          ],
          3,
        ),
      ],
    },
    ...rankProgress({ y: height - shape.rule, width, height: shape.rule }, tokens.palette.track),
  ];
}

function counts(tokens: SetTokens, shape: VerticalPlain): StyleNode[] {
  const { width, height } = SIDE;
  const cell = (height - shape.rule) / COUNTS.length;
  return [
    { type: 'rect', id: 'plate', width, height, fill: 'theme.surface' },
    { type: 'rect', id: 'rule', width, height: shape.rule, fill: 'theme.accent' },
    ...COUNTS.flatMap((count, index): StyleNode[] => {
      const y = shape.rule + index * cell;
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
                height: 1,
                fill: tokens.palette.divider,
              } satisfies StyleNode,
            ]),
        ...countTexts(tokens, count, {
          x: width / 2,
          label: y + 33,
          value: y + 78,
          size: 50,
          room: width - 10,
        }),
      ];
    }),
  ];
}

const LANES: LaneShape = { top: 0, foot: 4 };

function keys(tokens: SetTokens, shape: VerticalPlain): StyleNode[] {
  const width = 'var(--lane)';
  return [
    lanes('tracks', [
      { type: 'rect', id: 'track', width, height: 'var(--travel)', fill: 'theme.surface' },
    ]),
    risingPresses(LANES.top, (press) => [
      pressBar(press, {
        inset: 6,
        fill: `${press.held} ? ${QUIET_ACCENT} : mix(theme.muted, theme.surface, 0.55)`,
        radius: 2,
      }),
    ]),
    lanes('keys', [
      {
        type: 'rect',
        id: 'rule',
        width,
        height: shape.rule,
        fill: 'theme.accent',
        opacity: 0.4,
      },
      {
        type: 'rect',
        id: 'key',
        y: 'var(--keyTop)',
        width,
        height: 'var(--keyHeight)',
        fill: `${HELD} ? ${QUIET_PLATE} : ${tokens.palette.rest}`,
      },
      ...keyName(tokens, { colour: 'theme.text' }).map((node) => onChip(node)),
    ]),
  ];
}

export function plainDrawing(shape: VerticalPlain): VerticalDrawing {
  return {
    boxes: BOXES,
    playerVars: PLAYER_VARS,
    describes: {
      mapInfo: 'The title of the song over its star rating and the name of the difficulty.',
      playerInfo: 'A square profile picture with the name, the mods and the global rank beside it.',
      combo: 'The combo on a leaning plate, the highest so far under it while that is higher.',
      pp: 'The pp so far on a leaning plate, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it.',
    },
    song,
    player: (tokens) => player(tokens, shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
    counts: (tokens) => counts(tokens, shape),
    lanes: LANES,
    keys: (tokens) => keys(tokens, shape),
  };
}
