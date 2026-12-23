import type { StyleNode } from '../../../types.ts';
import { inkMuted, inkText, plateInk, platePalette } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalBlocks } from '../variant-token-types.ts';
import { BREAK_FLASH } from '../counters.ts';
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

const BOXES = {
  mapInfo: { x: 0, y: 212, width: 1080, height: 64 },
  playerInfo: { x: 0, y: 277, width: 1080, height: 110 },
  combo: { x: 120, y: 1361, width: 500, height: 140 },
  pp: { x: 624, y: 1361, width: 336, height: 140 },
  leaderboard: { x: 120, y: 1509, width: 560, height: 80 },
} as const satisfies VerticalBoxes;

const GAP = 4;
/** How far the texts stay from the sides of the frame, which the blocks over the playfield reach. */
const MARGIN = 40;
const SURFACE = 'theme.surface';
const LIGHT = 'theme.text';

const block = (
  id: string,
  x: number | string,
  width: number | string,
  height: number,
  fill: string,
): StyleNode => ({ type: 'rect', id, x, width, height, fill });

const SONG = { stars: 182, difficulty: 386, pad: 18, y: 47 } as const;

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
        songStars(tokens, { x: MARGIN + 40, y, size: 42, colour: ink, room: stars - MARGIN - 50 }),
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

function player(tokens: SetTokens, shape: VerticalBlocks): StyleNode[] {
  const { width } = BOXES.playerInfo;
  const { top, side, frame, row, mod } = PLAYER;
  const rank = `max(168, ${RANK_LENGTH} * 10 + 100)`;
  const ranked = 'var(--ranks) and player.globalRank != null';
  /** Where the block of the mods starts: after the rank. */
  const beside = `(${ranked} ? ${rank} + ${GAP} : 0)`;
  const half = (width - side) / 2 - GAP;
  const inner = side - 2 * frame;
  const light = plateInk(LIGHT, shape.ink);
  return [
    {
      ...block('name-block', 0, half, row, SURFACE),
      y: top,
      visible: 'var(--name) and player.name != null',
    },
    playerName(tokens, {
      x: half - 16,
      y: top + 35,
      align: 'right',
      size: 36,
      weight: 800,
      room: half - 16 - MARGIN,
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
                globalRank(tokens, {
                  height: row,
                  y: 35,
                  size: 34,
                  ink: light,
                  globe: { radius: 12, line: 4, gap: 8 },
                }),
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
          children: [
            playerMods(tokens, {
              ...mod,
              speed: { lead: 6, width: 68 },
              size: 30,
              weight: 800,
              ink: inkText(tokens),
              plate: { type: 'rect', width: mod.width, height: mod.height, fill: SURFACE },
            }),
          ],
        }),
      ],
    },
  ];
}

const RULE = 8;

function combo(tokens: SetTokens, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.combo;
  const side = 158;
  const main = `(${spec.second} ? ${width - side} : ${width})`;
  const { value, unit } = counterNumber(tokens, spec, {
    y: 115,
    size: 116,
    unitSize: 60,
    unitInk: 'theme.accent',
    digits: 'end',
  });
  const second = counterSecond(tokens, spec, {
    y: 0,
    size: 44,
    labelSize: 28,
    ink: inkText(tokens),
    labelInk: tokens.palette.neutral,
  });
  const line = (id: string, y: number, keeps: string, child: StyleNode): StyleNode =>
    fittedRow({
      id: `${id}-line`,
      fitId: `${id}-fit`,
      width: side,
      height,
      room: side - 20,
      gap: 0,
      align: 'center',
      keeps,
      children: [{ ...child, y }],
    });
  return [
    {
      ...block('plate', 0, width, height, SURFACE),
      animations: [{ keyframes: 'break', ...BREAK_FLASH }],
    },
    { ...block('rule', 0, width, RULE, 'theme.accent') },
    {
      type: 'group',
      id: 'numbers',
      width: main,
      height,
      origin: ['50%', '55%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width: main,
          height,
          room: `${main} - 44`,
          gap: 4,
          align: 'center',
          keeps: '55%',
          children: [value, unit],
        }),
      ],
    },
    {
      type: 'group',
      id: 'second',
      visible: spec.second,
      x: width - side,
      width: side,
      height,
      children: [
        {
          ...block('second-block', 0, side - RULE, height - 2 * RULE, platePalette(tokens).raised),
          y: 2 * RULE - RULE / 2,
        },
        line('label', 55, '35%', second.label),
        line('best', 109, '65%', second.value),
      ],
    },
  ];
}

function pp(tokens: SetTokens, shape: VerticalBlocks, spec: VerticalCounter): StyleNode[] {
  const { width, height } = BOXES.pp;
  const strip = 42;
  const ink = plateInk('theme.accent', shape.ink);
  const { value, unit } = counterNumber(tokens, spec, {
    y: `${spec.second} ? 82 : 103`,
    size: 92,
    unitSize: 44,
    ink,
    unitInk: ink,
    digits: 'end',
  });
  const second = counterSecond(tokens, spec, {
    y: height - 10,
    size: 32,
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
      room: width - 36,
      gap: 4,
      align: 'center',
      keeps: '40%',
      children: [value, unit],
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
  const gapWidth = 196;
  const gapX = place + GAP;
  const nameX = gapX + gapWidth + GAP;
  const bar = 8;
  const gap = gapTexts(tokens, { y: 51, size: 44, unitSize: 28 });
  const light = plateInk(LIGHT, shape.ink);
  return [
    block('place-block', 0, place, height, LIGHT),
    ownPlace(tokens, {
      x: place / 2,
      y: 58,
      align: 'center',
      size: 52,
      weight: 900,
      colour: light,
      room: place - 16,
    }),
    {
      type: 'group',
      id: 'next',
      visible: 'follow.height > 1',
      width,
      height,
      clip: true,
      children: [
        block('gap-block', gapX, gapWidth, height, platePalette(tokens).raised),
        block('name-block', nameX, width - nameX, height, SURFACE),
        rankFlash({
          type: 'rect',
          x: gapX,
          width: width - gapX,
          height,
          fill: 'theme.accent',
        }),
        nextRow(height, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(tokens, { x: gapX + 14, y: 27, width: 24, height: 20 }, 'theme.accent'),
              {
                type: 'group',
                id: 'gap-fit',
                x: gapX + 48,
                height,
                hug: true,
                fitWidth: gapWidth - 48 - 12,
                origin: [0, '60%'],
                layout: { direction: 'row', gap: 2 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          rivalName(tokens, {
            x: nameX + 16,
            y: 49,
            align: 'left',
            size: 36,
            weight: 700,
            room: width - nameX - 32,
          }),
        ]),
        ...rankProgress(
          { x: gapX, y: height - bar, width: width - gapX, height: bar },
          inkMuted(tokens),
        ),
      ],
    },
  ];
}

export function blocksDrawing(shape: VerticalBlocks): VerticalDrawing {
  return {
    boxes: BOXES,
    describes: {
      mapInfo:
        'A strip of blocks: the star rating, the title of the song and the name of the difficulty.',
      playerInfo:
        'A framed square profile picture between the name on one side and the global rank and the mods on the other.',
      combo: 'The combo in large figures on a block, the highest combo so far on one beside it.',
      pp: 'The pp so far on a block in the accent, the pp as a full combo from here on under it.',
      leaderboard:
        'Blocks in a row: the place of the play on the leaderboard, how far the next place is and who holds it.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    counter: (tokens, spec) =>
      spec.side === 'left' ? combo(tokens, spec) : pp(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
  };
}
