import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { inkMuted, inkText, plateInk, platePalette } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalBlocks } from '../variant-token-types.ts';
import { BREAK_FLASH, WHILE_FLASHING } from '../counters.ts';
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
  pressBar,
  risingPresses,
} from './sides.ts';
import type { LaneShape } from './sides.ts';
import {
  DIFFICULTY_SHOWN,
  MODS_SHOWN,
  RANK_LENGTH,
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
import { MODS_IN_LINE, aloneName, nameRow, playerFitVars } from './player-fit.ts';

const BOXES = {
  mapInfo: { x: 0, y: 232, width: 1080, height: 64 },
  playerInfo: { x: 0, y: 297, width: 1080, height: 110 },
  combo: { x: 200, y: 1324, width: 338, height: 178 },
  pp: { x: 542, y: 1324, width: 338, height: 178 },
  leaderboard: { x: 200, y: 1510, width: 416, height: 80 },
} as const satisfies VerticalBoxes;

const GAP = 4;
/** How far the texts stay from the sides of the frame, which the blocks over the playfield reach. */
const MARGIN = 72;
const SURFACE = 'theme.surface';
const LIGHT = 'theme.text';

const block = (
  id: string,
  x: number | string,
  width: number | string,
  height: number,
  fill: string,
): StyleNode => ({ type: 'rect', id, x, width, height, fill });

const SONG = { stars: 214, difficulty: 408, pad: 18, y: 47 } as const;

function song(tokens: SetTokens, shape: VerticalBlocks): StyleNode[] {
  const { width, height } = BOXES.mapInfo;
  const { stars, difficulty, pad, y } = SONG;
  const left = `(${STARS_SHOWN} ? ${stars + GAP} : 0)`;
  const right = `(${DIFFICULTY_SHOWN} ? ${difficulty + GAP} : 0)`;
  const from = `(${STARS_SHOWN} ? ${stars + GAP + pad} : ${MARGIN})`;
  const to = `(${DIFFICULTY_SHOWN} ? ${difficulty + GAP + pad} : ${MARGIN})`;
  const ink = plateInk('var(--accent)', shape.ink);
  return [
    {
      type: 'group',
      id: 'rating',
      visible: STARS_SHOWN,
      children: [
        block('stars-block', 0, stars, height, 'var(--accent)'),
        songStar(MARGIN + 16, 33, 16, ink),
        onChip(
          songStars(tokens, {
            x: MARGIN + 40,
            y,
            size: 42,
            colour: ink,
            room: stars - MARGIN - 50,
          }),
        ),
      ],
    },
    block('title-block', left, `${width} - ${left} - ${right}`, height, SURFACE),
    songTitle(tokens, {
      x: from,
      y,
      size: 42,
      weight: 800,
      room: `${width} - ${from} - ${to}`,
      floor: 0.68,
    }),
    {
      ...block(
        'difficulty-block',
        width - difficulty,
        difficulty,
        height,
        platePalette(tokens).raised,
      ),
      visible: DIFFICULTY_SHOWN,
    },
    onChip(
      songDifficulty(tokens, {
        x: width - (difficulty - pad + MARGIN) / 2,
        y: y - 3,
        align: 'center',
        size: 34,
        weight: 700,
        colour: inkText(tokens),
        room: difficulty - pad - MARGIN,
        floor: 0.83,
        bare: true,
      }),
    ),
  ];
}

const PLAYER = {
  /** Room over and under the picture, which shakes. */
  top: 7,
  side: 96,
  frame: 8,
  row: 46,
  mod: { width: 52, height: 46, gap: GAP },
} as const;

const NAME = { y: 42, size: 36 } as const;
const LINE_GAP = 12;
const PLAYER_SPEED = { lead: 6, width: 78 } as const;
/** Each half of the player, either side of the picture, and the room of the name in its half. */
const HALF = (BOXES.playerInfo.width - PLAYER.side) / 2 - GAP;
const NAME_ROOM = HALF - 16 - MARGIN;

/** The width of the block of a rank of `chars` characters. */
const rankBlock = (chars: string): string => `max(168, ${chars} * 10 + 100)`;

const PLAYER_VARS = playerFitVars({
  mods: { ...PLAYER.mod, speed: PLAYER_SPEED.lead + PLAYER_SPEED.width, size: 30 },
  fits: (rank) =>
    `var(--modsWidth) * var(--fit) <= ${HALF - 14 - MARGIN} - (${rankBlock(rank.chars)} + ${GAP})`,
  name: { room: `${NAME_ROOM}`, gap: LINE_GAP, size: NAME.size },
});

function player(tokens: SetTokens, shape: VerticalBlocks): StyleNode[] {
  const { width } = BOXES.playerInfo;
  const { top, side, frame, row, mod } = PLAYER;
  const rank = rankBlock(RANK_LENGTH);
  const ranked = 'var(--ranks) and player.globalRank != null';
  /** Where the block of the mods starts: after the rank. */
  const beside = `(${ranked} ? ${rank} + ${GAP} : 0)`;
  const half = HALF;
  const inner = side - 2 * frame;
  const light = plateInk(LIGHT, shape.ink);
  const mods = playerMods(tokens, {
    ...mod,
    speed: PLAYER_SPEED,
    size: 30,
    weight: 800,
    ink: inkText(tokens),
    plate: { type: 'rect', width: mod.width, height: mod.height, fill: SURFACE },
  });
  const name = playerName(tokens, {
    x: half - 16,
    y: NAME.y,
    align: 'right',
    size: NAME.size,
    weight: 800,
    room: NAME_ROOM,
  });
  return [
    {
      ...block('name-block', 0, half, row, SURFACE),
      y: top,
      visible: '(var(--name) and player.name != null) or var(--modsUp)',
    },
    aloneName(name),
    nameRow({
      mods,
      name,
      gap: LINE_GAP,
      baseline: NAME.y,
      size: NAME.size,
      modsHeight: mod.height,
      x: MARGIN,
      width: NAME_ROOM,
      room: `${NAME_ROOM}`,
      align: 'end',
    }),
    playerPicture(tokens, {
      x: (width - inner) / 2,
      y: top + frame,
      side: inner,
      radius: 0,
      initial: { size: 50, weight: 900 },
      edge: 6,
      under: [
        {
          type: 'rect',
          id: 'picture-frame',
          x: -frame,
          y: -frame,
          width: side,
          height: side,
          fill: SURFACE,
        },
        {
          type: 'rect',
          id: 'picture-bar',
          x: -frame,
          y: inner,
          width: side,
          height: frame,
          fill: 'theme.accent',
        },
      ],
    }),
    {
      type: 'group',
      id: 'line',
      x: width - half,
      y: top,
      children: [
        {
          type: 'group',
          id: 'rank-block',
          visible: ranked,
          children: [
            block('rank-fill', 0, rank, row, LIGHT),
            fittedRow({
              id: 'rank-line',
              fitId: 'rank-fit',
              width: rank,
              height: row,
              room: `${rank} - 20`,
              gap: 0,
              align: 'center',
              keeps: '50%',
              children: [
                onChip(
                  globalRank(tokens, {
                    height: row,
                    y: 35,
                    size: 34,
                    ink: light,
                    globe: { radius: 12, line: 4, gap: 8 },
                  }),
                ),
              ],
            }),
          ],
        },
        {
          ...block('mods-block', beside, `${half} - ${beside}`, row, SURFACE),
          visible: `(${ranked}) or (${MODS_SHOWN})`,
        },
        fittedRow({
          id: 'mods-line',
          fitId: 'mods-fit',
          x: `${beside} + 14`,
          width: `${half - 14 - MARGIN} - ${beside}`,
          height: row,
          room: `${half - 14 - MARGIN} - ${beside}`,
          gap: 0,
          keeps: '50%',
          children: [{ ...mods, visible: MODS_IN_LINE }],
        }),
      ],
    },
  ];
}

const RULE = 8;

const STRIP = 48;

const COMBO_FIGURES = { size: 102, fits: 106 } as const;
const PP_FIGURES = { size: 102, fits: 103 } as const;

function combo(tokens: SetTokens, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const { value, unit } = counterNumber(tokens, spec, {
    y: [105, 129],
    ...COMBO_FIGURES,
    unitSize: 40,
    unitInk: 'theme.accent',
    digits: 'end',
  });
  const second = counterSecond(tokens, spec, {
    y: height - 13,
    size: 34,
    labelSize: 28,
    ink: inkText(tokens),
    labelInk: tokens.palette.neutral,
    digits: 'end',
  });
  return [
    {
      ...block('plate', 0, width, height, SURFACE),
      animations: [{ keyframes: 'break', ...BREAK_FLASH }],
    },
    block('rule', 0, width, RULE, 'theme.accent'),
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
          room: width - 28,
          gap: 4,
          align: 'center',
          keeps: '45%',
          children: [onChip(value, WHILE_FLASHING), onChip(unit, WHILE_FLASHING)],
        }),
      ],
    },
    {
      type: 'group',
      id: 'second',
      visible: spec.second,
      width,
      height,
      children: [
        {
          ...block('second-block', 0, width, STRIP, platePalette(tokens).raised),
          y: height - STRIP,
        },
        fittedRow({
          id: 'second-line',
          fitId: 'second-fit',
          width,
          height,
          room: width - 32,
          gap: 10,
          align: 'center',
          keeps: '85%',
          children: [onChip(second.label), onChip(second.value)],
        }),
      ],
    },
  ];
}

function pp(tokens: SetTokens, shape: VerticalBlocks, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.pp;
  const strip = STRIP;
  const ink = plateInk('theme.accent', shape.ink);
  const { value, unit } = counterNumber(tokens, spec, {
    y: [102, 126],
    ...PP_FIGURES,
    unitSize: 36,
    ink,
    unitInk: ink,
    digits: 'end',
  });
  const second = counterSecond(tokens, spec, {
    y: height - 13,
    size: 34,
    labelSize: 28,
    digits: 'end',
  });
  return [
    block('plate', 0, width, height, 'theme.accent'),
    fittedRow({
      id: 'main-line',
      fitId: 'main-fit',
      width,
      height,
      room: width - 12,
      gap: 4,
      align: 'center',
      keeps: '40%',
      children: [onChip(value), onChip(unit)],
    }),
    {
      type: 'group',
      id: 'second',
      visible: spec.second,
      width,
      height,
      children: [
        { ...block('second-block', 0, width, strip, SURFACE), y: height - strip },
        fittedRow({
          id: 'second-line',
          fitId: 'second-fit',
          width,
          height,
          room: width - 32,
          gap: 10,
          align: 'center',
          keeps: '85%',
          children: [second.label, second.value],
        }),
      ],
    },
  ];
}

function rank(tokens: SetTokens, shape: VerticalBlocks): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const place = 126;
  const gapX = place + GAP;
  const bar = 8;
  const gap = gapTexts(tokens, { y: 34, size: 34, unitSize: 28 });
  const light = plateInk(LIGHT, shape.ink);
  return [
    block('place-block', 0, place, height, LIGHT),
    onChip(
      ownPlace(tokens, {
        x: place / 2,
        y: 58,
        align: 'center',
        size: 52,
        weight: 900,
        colour: light,
        room: place - 16,
      }),
    ),
    {
      type: 'group',
      id: 'next',
      visible: 'follow.height > 1',
      width,
      height,
      clip: true,
      children: [
        block('gap-block', gapX, width - gapX, height, SURFACE),
        rankFlash({
          type: 'rect',
          x: gapX,
          width: width - gapX,
          height,
          fill: 'theme.accent',
        }),
        nextRow(
          height,
          [
            {
              type: 'group',
              id: 'gap-part',
              visible: GAP_KNOWN,
              children: [
                rankArrow(tokens, { x: gapX + 16, y: 14, width: 22, height: 18 }, 'theme.accent'),
                {
                  type: 'group',
                  id: 'gap-fit',
                  x: gapX + 46,
                  height,
                  hug: true,
                  fitWidth: width - gapX - 62,
                  origin: [0, '30%'],
                  layout: { direction: 'row', gap: 2 },
                  children: [gap.value, gap.unit],
                },
              ],
            },
            rivalName(tokens, {
              x: gapX + 16,
              y: 64,
              align: 'left',
              size: 30,
              weight: 700,
              room: width - gapX - 32,
            }),
          ],
          4,
        ),
        ...rankProgress(
          { x: gapX, y: height - bar, width: width - gapX, height: bar },
          inkMuted(tokens),
        ),
      ],
    },
  ];
}

function counts(tokens: SetTokens): StyleNode[] {
  const { width, height } = SIDE;
  const cell = (height + GAP) / COUNTS.length;
  return [
    ...COUNTS.flatMap((count, index): StyleNode[] => {
      const y = index * cell;
      return [
        { ...block(`${count.id}-block`, 0, width, cell - GAP, SURFACE), y },
        ...countTexts(tokens, count, {
          x: width / 2,
          label: y + (index === 0 ? 36 : 32),
          value: y + 80,
          size: 50,
          room: width - 10,
        }),
      ];
    }),
    block('rule', 0, width, RULE, 'theme.accent'),
  ];
}

const LANES: LaneShape = { top: 0, foot: GAP };

function keys(tokens: SetTokens): StyleNode[] {
  const width = 'var(--lane)';
  return [
    lanes('tracks', [{ type: 'rect', id: 'track', width, height: 'var(--travel)', fill: SURFACE }]),
    risingPresses(LANES.top, (press) => [
      pressBar(press, {
        inset: 3,
        fill: `${press.held} ? ${QUIET_ACCENT} : mix(theme.muted, theme.surface, 0.55)`,
      }),
    ]),
    lanes('keys', [
      { type: 'rect', id: 'rule', width, height: RULE, fill: 'theme.accent', opacity: 0.4 },
      {
        type: 'rect',
        id: 'key',
        y: 'var(--keyTop)',
        width,
        height: 'var(--keyHeight)',
        fill: `${HELD} ? ${QUIET_PLATE} : ${SURFACE}`,
      },
      ...keyName(tokens, { colour: LIGHT }).map((node) => onChip(node, HELD)),
    ]),
  ];
}

export function blocksDrawing(shape: VerticalBlocks): VerticalDrawing {
  return {
    boxes: BOXES,
    playerVars: PLAYER_VARS,
    describes: {
      mapInfo:
        'A strip of blocks: the star rating, the title of the song and the name of the difficulty.',
      playerInfo:
        'A framed square profile picture between the name on one side and the global rank and the mods on the other.',
      combo:
        'The combo in large figures on a block, and on one under it the highest so far while that is higher.',
      pp: 'The pp so far on a block in the accent, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard on a block, how far the next place is over who holds it on another.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) =>
      spec.side === 'left' ? combo(tokens, spec) : pp(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
    counts,
    lanes: LANES,
    keys,
  };
}
