/** Plates of paper with the second ink beside them; the highest combo and the pp of a full combo stand on a stub, as on a ticket. */

import type { StyleNode } from '../../../types.ts';
import { inkRect, rect } from '../../paper-draw.ts';
import { starPoints } from '../../shared.ts';
import { paperChip, paperPlate } from '../paper.ts';
import { platePalette, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalPaper } from '../variant-token-types.ts';
import { counterNumber, counterSecond } from './counters.ts';
import type { VerticalCounter, VerticalDrawing } from './drawing.ts';
import { fittedRow, onBaseline } from './geometry.ts';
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
  STARS_SHOWN,
  globalRank,
  playerMods,
  playerName,
  playerPicture,
  songDifficulty,
  songTitle,
  starsRoom,
} from './top-parts.ts';

const BOXES = {
  mapInfo: { x: 548, y: 212, width: 412, height: 130 },
  playerInfo: { x: 108, y: 200, width: 428, height: 150 },
  combo: { x: 120, y: 1395, width: 415, height: 120 },
  pp: { x: 545, y: 1395, width: 415, height: 120 },
  leaderboard: { x: 392, y: 1525, width: 568, height: 75 },
} as const satisfies VerticalBoxes;

const STARS = { height: 42, pad: 12, star: 13, numberX: 34, size: 31, gap: 12 } as const;

/** The title over the star rating, on a block of the accent, and the name of the difficulty. */
function song(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const width = BOXES.mapInfo.width - off;
  const margin = 18;
  const room = width - 2 * margin;
  const starsWidth = `(${STARS_SHOWN} ? ${2 * STARS.pad + STARS.numberX + STARS.gap} + ${starsRoom(STARS.size)} : 0)`;
  return [
    paperPlate(shape, 'plate', { width, height: BOXES.mapInfo.height - off, off }),
    songTitle(tokens, { x: margin, y: 52, size: 42, weight: 900, room, floor: 0.68 }),
    {
      type: 'group',
      id: 'line',
      x: margin,
      y: 70,
      height: STARS.height,
      layout: { direction: 'row', gap: STARS.gap },
      children: [
        paperChip(shape, 'rating', {
          height: STARS.height,
          padX: STARS.pad,
          off: 0,
          fill: 'var(--accent)',
          visible: STARS_SHOWN,
          children: [
            {
              type: 'polygon',
              id: 'star',
              x: STARS.star,
              y: STARS.height / 2,
              points: starPoints(STARS.star),
              fill: 'theme.text',
            },
            onBaseline(
              setText(tokens, {
                id: 'stars',
                text: '{beatmap.stars.text}',
                x: STARS.numberX,
                y: 32,
                size: STARS.size,
                weight: tokens.numberWeight,
              }),
            ),
          ],
        }),
        songDifficulty(tokens, {
          x: 0,
          y: 31,
          size: 30,
          weight: 700,
          colour: shape.secondInk,
          room: `${room} - ${starsWidth}`,
          floor: 0.93,
          bare: true,
        }),
      ],
    },
  ];
}

/** The picture and its frame, inset by what its corners need when it shakes. */
const FRAME = { inset: 12, line: 6, side: 124 } as const;
const PICTURE_SIDE = FRAME.side - 2 * FRAME.line;
const BESIDE = FRAME.inset + FRAME.side + 10;
const CHIP = { pad: 14, name: 60, line: 50 } as const;
const MOD = { width: 50, height: 34, gap: 4 } as const;

/** The picture in a frame of paper, and right of it the name over the mods and the global rank. */
function player(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const { width } = BOXES.playerInfo;
  const x = `(var(--avatar) ? ${BESIDE} : ${FRAME.inset})`;
  const chipRoom = `(${width - off} - ${x})`;
  const room = `(${chipRoom} - ${2 * CHIP.pad})`;
  const frame = { x: -FRAME.line, y: -FRAME.line, width: FRAME.side, height: FRAME.side };
  const mods = 'var(--showMods) and (length(play.modList) ?? 0) > 0';
  const rank = 'var(--ranks) and player.globalRank != null';
  return [
    playerPicture(tokens, {
      x: FRAME.inset + FRAME.line,
      y: FRAME.inset + FRAME.line,
      side: PICTURE_SIDE,
      radius: 0,
      initial: { size: 62, weight: 900 },
      edge: 6,
      under: [
        inkRect('frame-ink', frame, shape.secondInk, off),
        rect('frame', { ...frame, fill: 'theme.surface' }),
      ],
    }),
    {
      type: 'group',
      id: 'texts',
      x,
      y: FRAME.inset,
      children: [
        {
          type: 'group',
          id: 'name-place',
          x: CHIP.pad,
          children: [
            paperChip(shape, 'name-chip', {
              height: CHIP.name,
              padX: CHIP.pad,
              off,
              visible: 'var(--name) and player.name != null',
              children: [playerName(tokens, { x: 0, y: 44, size: 40, weight: 900, room })],
            }),
          ],
        },
        fittedRow({
          id: 'line',
          fitId: 'line-fit',
          y: FRAME.side - CHIP.line,
          width,
          height: CHIP.line,
          room: chipRoom,
          gap: 0,
          keeps: '50%',
          children: [
            paperChip(shape, 'line-chip', {
              height: CHIP.line,
              padX: CHIP.pad - 2,
              off,
              visible: `(${mods}) or (${rank})`,
              children: [
                {
                  type: 'group',
                  id: 'line-row',
                  y: (CHIP.line - MOD.height) / 2,
                  hug: true,
                  layout: { direction: 'row', gap: 12 },
                  children: [
                    playerMods(tokens, {
                      ...MOD,
                      size: 28,
                      weight: 900,
                      plate: {
                        type: 'rect',
                        width: MOD.width,
                        height: MOD.height,
                        fill: platePalette(tokens).raised,
                      },
                    }),
                    globalRank(tokens, {
                      height: MOD.height,
                      y: 28,
                      size: 31,
                      globe: { radius: 11.5, line: 4, gap: 7 },
                    }),
                  ],
                },
              ],
            }),
          ],
        }),
      ],
    },
  ];
}

const STUB = 142;
const HOLES = { count: 8, width: 4, height: 7 } as const;

/** A number with its unit on paper, and what it is held against on a stub of the accent. */
function counter(tokens: SetTokens, shape: VerticalPaper, spec: VerticalCounter): StyleNode[] {
  const { off } = shape;
  const width = BOXES.combo.width - off;
  const height = BOXES.combo.height - off;
  const main = width - STUB;
  const { value, unit } = counterNumber(tokens, spec, { y: 86, size: 84, unitSize: 38 });
  const second = counterSecond(tokens, spec, { y: 0, size: 33, labelSize: 28 });
  const onStub = { x: STUB / 2, align: 'center', maxWidth: STUB - 20, shrink: 'both' } as const;
  return [
    paperPlate(shape, 'plate', { width, height, off }),
    {
      type: 'group',
      id: 'numbers',
      x: `${spec.second} ? 0 : ${STUB / 2}`,
      width: main,
      height,
      origin: ['50%', '50%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width: main,
          height,
          room: main - 28,
          gap: 3,
          align: 'center',
          keeps: '50%',
          children: [value, { ...unit, colour: 'theme.accent' }],
        }),
      ],
    },
    {
      type: 'group',
      id: 'stub',
      visible: spec.second,
      x: main,
      width: STUB,
      height,
      children: [
        rect('stub-plate', { width: STUB, height, fill: 'theme.accent' }),
        {
          type: 'repeat',
          id: 'stub-holes',
          count: HOLES.count,
          max: HOLES.count,
          item: {
            type: 'rect',
            id: 'stub-hole',
            x: -HOLES.width / 2,
            y: `(index + 0.5) * ${height / HOLES.count} - ${HOLES.height / 2}`,
            width: HOLES.width,
            height: HOLES.height,
            fill: shape.secondInk,
          },
        },
        { ...second.label, ...onStub, y: 45, colour: 'theme.text' },
        { ...second.value, ...onStub, y: 86, colour: 'theme.text' },
      ],
    },
  ];
}

/** The place on a block of the accent, the gap and who holds the next place, over the bar. */
function rank(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const width = BOXES.leaderboard.width - off;
  const height = BOXES.leaderboard.height - off;
  const place = 130;
  const bar = 8;
  const gap = gapTexts(tokens, { y: 44, size: 38, unitSize: 28 });
  return [
    paperPlate(shape, 'plate', { width, height, off }),
    rankFlash({ type: 'rect', width, height, fill: 'theme.accent' }),
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      clip: true,
      children: [
        nextRow(40, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(tokens, { x: place + 16, y: 21, width: 22, height: 18 }, shape.secondInk),
              {
                type: 'group',
                id: 'gap-fit',
                x: place + 46,
                height,
                hug: true,
                fitWidth: 122,
                origin: [0, '62%'],
                layout: { direction: 'row', gap: 2 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          {
            ...rivalName(tokens, {
              x: width - 16,
              y: 43,
              align: 'right',
              size: 33,
              weight: 700,
              room: 216,
            }),
            colour: 'theme.text',
          },
        ]),
        rect('place-block', { width: place, height, fill: 'theme.accent' }),
        ownPlace(tokens, {
          x: place / 2,
          y: 51,
          align: 'center',
          size: 46,
          weight: 900,
          colour: 'theme.text',
          room: place - 16,
        }),
      ],
    },
    ...rankProgress(
      { x: place, y: height - bar, width: width - place, height: bar },
      platePalette(tokens).raised,
      shape.secondInk,
    ),
  ];
}

export function paperDrawing(shape: VerticalPaper): VerticalDrawing {
  return {
    boxes: BOXES,
    describes: {
      mapInfo:
        'The title of the song on a paper plate, over its star rating and the name of the difficulty.',
      playerInfo:
        'A profile picture in a paper frame with the name, the mods and the global rank on chips beside it.',
      combo: 'The combo on a paper ticket, the highest combo so far on its stub.',
      pp: 'The pp so far on a paper ticket, the pp as a full combo from here on on its stub.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it, on a paper plate.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
  };
}
