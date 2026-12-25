import type { StyleNode } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalLines } from '../variant-token-types.ts';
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
  withBar,
  withoutBar,
  rivalName,
} from './rank-parts.ts';
import {
  COUNTS,
  HELD,
  QUIET_ACCENT,
  SIDE,
  countTexts,
  keyName,
  lanes,
  risingPresses,
} from './sides.ts';
import type { LaneShape } from './sides.ts';
import {
  MODS_SHOWN,
  STARS_SHOWN,
  globalRank,
  playerMods,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songStars,
  songTitle,
} from './top-parts.ts';
import { RANKED, nameWidth, playerFitVars, rankText } from './player-fit.ts';

const BOXES = {
  mapInfo: { x: 72, y: 230, width: 936, height: 104 },
  playerInfo: { x: 72, y: 335, width: 936, height: 78 },
  combo: { x: 200, y: 1324, width: 330, height: 174 },
  pp: { x: 550, y: 1324, width: 330, height: 174 },
  leaderboard: { x: 200, y: 1506, width: 390, height: 84 },
} as const satisfies VerticalBoxes;

const INK = 'var(--ink)';

function edged(tokens: SetTokens, { edge, edgeColour }: VerticalLines): SetTokens {
  return {
    ...tokens,
    outline: { width: edge, colour: edgeColour },
    numberWeight: 400,
    primaryWeight: 300,
  };
}

function line(
  shape: VerticalLines,
  id: string,
  at: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  fill: string = INK,
): StyleNode[] {
  const by = shape.edge - 1;
  return [
    {
      type: 'rect',
      id: `${id}-edge`,
      x: at.x,
      y: at.y - by,
      width: at.width,
      height: at.height + 2 * by,
      fill: shape.edgeColour,
      outlineEdge: { auto: true, ink: INK },
    },
    { type: 'rect', id, ...at, fill },
  ];
}

/** Room for the ends of slanted letters, which lean out of the width they are measured with. */
const slanted = (text: StyleNode): StyleNode => ({ ...text, bleed: 16 });

function song(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.mapInfo;
  return [
    slanted(songTitle(tokens, { x: 4, y: 52, size: 56, weight: 500, room: 540, floor: 0.62 })),
    {
      ...songDifficulty(tokens, {
        x: width - 4,
        y: 52,
        align: 'right',
        size: 30,
        weight: 500,
        colour: INK,
        room: 362,
        floor: 0.94,
        bare: true,
      }),
      uppercase: 'theme.uppercase',
      letterSpacing: 2,
    },
    {
      ...fittedRow({
        id: 'rating',
        fitId: 'rating-fit',
        width,
        height,
        room: 160,
        gap: 6,
        align: 'center',
        keeps: '80%',
        children: [
          {
            type: 'group',
            id: 'star-part',
            width: 34,
            height,
            children: [songStar(16, 84, 15, 'var(--accent)')],
          },
          songStars(tokens, { x: 0, y: 96, size: 36 }),
        ],
      }),
      visible: STARS_SHOWN,
    },
  ];
}

const PICTURE = 68;
const MOD = { width: 56, height: 38, gap: 8 } as const;
const PLAYER_SPEED = { lead: 8, width: 77 } as const;
const LINE_GAP = 20;
const GLOBE = { radius: 13, line: 3, gap: 9 } as const;
const RANK_SIZE = 36;
/** Where the name starts, and the room of the line of the mods and the rank right of it. */
const NAME_X = '(var(--avatar) ? 92 : 4)';
const LINE_ROOM = 482;

/** The line of the player takes room from the name when it would be drawn too small in its own. */
const PLAYER_VARS = ((): Record<string, string> => {
  const beside = LINE_GAP + 2 * GLOBE.radius + GLOBE.gap;
  const rank = rankText('rankText');
  const want = `((${MODS_SHOWN}) ? var(--modsWidth) + ((${RANKED}) ? ${beside} + ${rank.width(RANK_SIZE)} : 0) : 0) * var(--fit)`;
  // The width is an estimate: taken at a larger size, so that a name of wide letters still reads.
  const most = `${BOXES.playerInfo.width - 28} - ${NAME_X} - (${nameWidth(32)})`;
  return {
    ...playerFitVars({
      mods: { ...MOD, speed: PLAYER_SPEED.lead + PLAYER_SPEED.width, size: 28 },
      fits: (written) =>
        `(var(--modsWidth) + ${beside} + ${written.width(RANK_SIZE)}) * var(--fit) <= ${LINE_ROOM}`,
      rankSize: RANK_SIZE,
    }),
    lineRoom: `max(${LINE_ROOM}, min(${want}, ${most}))`,
  };
})();

function player(tokens: SetTokens, shape: VerticalLines): StyleNode[] {
  const { width, height } = BOXES.playerInfo;
  const frame = (id: string, stroke: number, colour: string): StyleNode => ({
    type: 'rect',
    id,
    width: MOD.width,
    height: MOD.height,
    stroke: { width: stroke, colour, align: 'inside' },
  });
  return [
    playerPicture(tokens, {
      x: 5,
      y: 5,
      side: PICTURE,
      radius: 0,
      initial: { size: 40, weight: 300 },
      edge: 4,
    }),
    slanted(
      playerName(tokens, {
        x: NAME_X,
        y: 55,
        size: 48,
        weight: 500,
        room: `${width - 28} - var(--lineRoom) - ${NAME_X}`,
      }),
    ),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      x: `${width - 8} - var(--lineRoom)`,
      width: 'var(--lineRoom) + 4',
      height,
      room: 'var(--lineRoom)',
      gap: LINE_GAP,
      align: 'end',
      keeps: '50%',
      children: [
        {
          type: 'group',
          id: 'mods-part',
          visible: MODS_SHOWN,
          hug: true,
          height,
          children: [
            {
              ...playerMods(tokens, {
                ...MOD,
                speed: PLAYER_SPEED,
                size: 28,
                weight: 500,
                ink: INK,
                plate: {
                  type: 'group',
                  children: [
                    {
                      ...frame('mod-edge', shape.edge + 2, shape.edgeColour),
                      outlineEdge: { auto: true, ink: INK },
                    },
                    frame('mod-line', 2, INK),
                  ],
                },
              }),
              y: (height - MOD.height) / 2,
            },
          ],
        },
        globalRank(tokens, {
          height,
          y: 51,
          size: RANK_SIZE,
          ink: INK,
          globe: GLOBE,
          edge: { width: shape.edge - 1, colour: shape.edgeColour },
        }),
      ],
    }),
  ];
}

const COMBO_FIGURES = { size: 98, fits: 104 } as const;
const PP_FIGURES = { size: 95, fits: 95 } as const;

function counter(tokens: SetTokens, shape: VerticalLines, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const align = spec.side === 'left' ? {} : ({ align: 'end' } as const);
  const digits = spec.side === 'left' ? 'close' : 'end';
  const { value, unit } = counterNumber(tokens, spec, {
    y: [114, 124],
    ...(spec.side === 'left' ? COMBO_FIGURES : PP_FIGURES),
    unitSize: 32,
    unitInk: INK,
    digits,
  });
  const second = counterSecond(tokens, spec, {
    y: height - 14,
    size: 32,
    labelSize: 28,
    labelInk: INK,
    digits,
  });
  const row = { x: 4, width: width - 8, height, room: width - 12, ...align };
  return [
    ...line(shape, 'rule', { x: 0, y: 3, width, height: 2 }),
    {
      type: 'group',
      id: 'numbers',
      width,
      height,
      origin: [spec.side === 'left' ? 0 : '100%', '70%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          ...row,
          id: 'main-line',
          fitId: 'main-fit',
          room: width - 8,
          gap: 8,
          keeps: '70%',
          children: [value, unit],
        }),
      ],
    },
    {
      ...fittedRow({
        ...row,
        id: 'second',
        fitId: 'second-fit',
        gap: 12,
        keeps: '85%',
        children: [second.label, second.value],
      }),
      visible: spec.second,
    },
  ];
}

function rank(tokens: SetTokens, shape: VerticalLines): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const gap = gapTexts(tokens, { y: 30, size: 34, unitSize: 28 });
  const bar = { x: 0, y: 74, width, height: 4 };
  const [track] = line(shape, 'track', bar);
  const place = { x: 4, y: 56, size: 62, weight: 500, room: 128, bleed: 16 } as const;
  return [
    ownPlace(tokens, { ...place, colour: 'theme.accent' }),
    {
      type: 'group',
      id: 'strip',
      width,
      height: 72,
      clip: true,
      children: [
        nextRow(80, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(tokens, { x: 150, y: 11, width: 22, height: 18 }, 'theme.accent'),
              {
                type: 'group',
                id: 'gap-fit',
                x: 182,
                height,
                hug: true,
                fitWidth: 220,
                origin: [0, '30%'],
                layout: { direction: 'row', gap: 4 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          slanted(
            rivalName(tokens, {
              x: 150,
              y: 63,
              align: 'left',
              size: 34,
              weight: 500,
              room: 228,
            }),
          ),
        ]),
      ],
    },
    withBar(track!),
    ...rankProgress(bar, `alpha(${INK}, 0.45)`),
    withBar(rankFlash({ type: 'rect', ...bar, y: 70, height: 12, fill: 'theme.accent' }, 1)),
    // With no line to flash on, the number of the place is what turns light.
    withoutBar(
      rankFlash(
        { type: 'group', children: [ownPlace(tokens, { ...place, colour: INK, id: 'lit' })] },
        1,
        'place',
      ),
    ),
  ];
}

function counts(tokens: SetTokens, shape: VerticalLines): StyleNode[] {
  const { width, height } = SIDE;
  const first = 6;
  const cell = (height - first) / COUNTS.length;
  return [
    ...line(shape, 'rule', { x: 0, y: 2, width, height: 2 }),
    ...COUNTS.flatMap((count, index): StyleNode[] => {
      const y = first + index * cell;
      return [
        ...(index === 0
          ? []
          : line(shape, `${count.id}-line`, { x: 22, y, width: width - 44, height: 1 })),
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

const LANES: LaneShape = { top: 6, foot: 8 };

function keys(tokens: SetTokens, shape: VerticalLines): StyleNode[] {
  const by = shape.edge - 1;
  const inset = 'var(--lane) * 0.36';
  const across = (id: string, y: string, height: number, fill: string): StyleNode[] => [
    {
      type: 'rect',
      id: `${id}-edge`,
      y: `${y} - ${by}`,
      width: 'var(--lane)',
      height: height + 2 * by,
      fill: shape.edgeColour,
      outlineEdge: { auto: true, ink: INK },
    },
    { type: 'rect', id, y, width: 'var(--lane)', height, fill },
  ];
  return [
    risingPresses(LANES.top, (press) => [
      {
        type: 'rect',
        id: 'press-edge',
        x: `${inset} - ${by}`,
        width: `var(--lane) - 2 * ${inset} + ${2 * by}`,
        height: press.height,
        fill: shape.edgeColour,
        outlineEdge: { auto: true, ink: INK },
      },
      {
        type: 'rect',
        id: 'press-bar',
        x: inset,
        width: `var(--lane) - 2 * ${inset}`,
        height: press.height,
        fill: `${press.held} ? ${QUIET_ACCENT} : mix(${INK}, ${shape.edgeColour}, 0.45)`,
      },
    ]),
    lanes('keys', [
      { type: 'group', id: 'rule-part', opacity: 0.4, children: across('rule', '2', 2, INK) },
      ...across(
        'key',
        'var(--keyTop) - 4',
        3,
        `${HELD} ? theme.accent : mix(${INK}, ${shape.edgeColour}, 0.45)`,
      ),
      ...keyName(tokens, { colour: INK }),
    ]),
  ];
}

export function linesDrawing(shape: VerticalLines): VerticalDrawing {
  const on = (tokens: SetTokens): SetTokens => edged(tokens, shape);
  return {
    boxes: BOXES,
    playerVars: PLAYER_VARS,
    describes: {
      mapInfo:
        'The title of the song in italics and the name of the difficulty, the star rating centred under them.',
      playerInfo:
        'The profile picture and the name in italics, the mods and the global rank at the other side.',
      combo:
        'The combo in large light figures under a thin rule, the highest so far under it while that is higher.',
      pp: 'The pp so far in large light figures under a thin rule, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard in italics, how far the next place is and who holds it, over a thin bar.',
    },
    song: (tokens) => song(on(tokens)),
    player: (tokens) => player(on(tokens), shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) => counter(on(tokens), shape, spec),
    rank: (tokens) => rank(on(tokens), shape),
    counts: (tokens) => counts(on(tokens), shape),
    lanes: LANES,
    keys: (tokens) => keys(on(tokens), shape),
  };
}
