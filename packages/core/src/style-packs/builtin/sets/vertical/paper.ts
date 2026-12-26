import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { inkRect, rect } from '../../paper-draw.ts';
import { paperChip, paperPlate } from '../paper.ts';
import { accuracyParts } from '../paper-top-row.ts';
import { platePalette } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalPaper } from '../variant-token-types.ts';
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
  starsRoom,
} from './top-parts.ts';
import { MODS_IN_LINE, aloneName, nameRow, playerFitVars } from './player-fit.ts';

const BOXES = {
  mapInfo: { x: 576, y: 242, width: 432, height: 130 },
  playerInfo: { x: 60, y: 230, width: 508, height: 150 },
  combo: { x: 200, y: 1324, width: 335, height: 182 },
  pp: { x: 545, y: 1324, width: 335, height: 182 },
  leaderboard: { x: 464, y: 1514, width: 416, height: 76 },
} as const satisfies VerticalBoxes;

const ACCURACY_BOX = { x: 200, y: 1516, width: 260, height: 72 } as const;

/** One size for the whole play: at this one `100.00%` with `SS` fits, and `SSH` is drawn smaller. */
const ACCURACY = { size: 36, letter: 24, shift: 8, gap: 14, under: 3, margin: 20 } as const;

function accuracy(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off, secondInk } = shape;
  const width = ACCURACY_BOX.width - off;
  const height = ACCURACY_BOX.height - off;
  const middle = String(height / 2);
  return [
    paperPlate(shape, 'plate', { width, height, off }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: width - 2 * ACCURACY.margin,
      gap: ACCURACY.gap,
      align: 'center',
      keeps: '50%',
      children: accuracyParts(tokens, {
        y: middle,
        size: ACCURACY.size,
        letter: ACCURACY.letter,
        shift: ACCURACY.shift,
        secondInk,
        off: ACCURACY.under,
        height: String(height),
      }),
    }),
  ];
}

const STARS = { height: 42, pad: 12, star: 13, numberX: 34, size: 31, gap: 12 } as const;

function song(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const width = BOXES.mapInfo.width - off;
  const margin = 18;
  const room = width - 2 * margin;
  const starsWidth = `(${STARS_SHOWN} ? ${2 * STARS.pad + STARS.numberX + STARS.gap} + ${starsRoom(tokens, STARS.size, 0.53)} : 0)`;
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
            songStar(STARS.star, STARS.height / 2, STARS.star, 'theme.text'),
            onChip(songStars(tokens, { x: STARS.numberX, y: 32, size: STARS.size })),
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
const BESIDE = FRAME.inset + FRAME.side + 7;
const CHIP = { pad: 14, name: 60, line: 50 } as const;
const MOD = { width: 48, height: 34, gap: 2 } as const;
const PLAYER_SPEED = { lead: 6, width: 76 } as const;
const NAME = { y: 44, size: 40 } as const;
const LINE_GAP = 9;
const GLOBE = { radius: 10.5, line: 4, gap: 5 } as const;
const RANK_SIZE = 29;

/** The room of a chip of the player: right of the picture, or the whole box without one. */
function chipRoomOf({ off }: VerticalPaper): string {
  return `(${BOXES.playerInfo.width - off} - (var(--avatar) ? ${BESIDE} : ${FRAME.inset}))`;
}

function playerVars(shape: VerticalPaper): Record<string, string> {
  const chipRoom = chipRoomOf(shape);
  return playerFitVars({
    mods: { ...MOD, speed: PLAYER_SPEED.lead + PLAYER_SPEED.width, size: 28 },
    fits: (rank) =>
      `(var(--modsWidth) + ${LINE_GAP + 2 * GLOBE.radius + GLOBE.gap} + ${rank.width(RANK_SIZE)}) * var(--fit) <= ${chipRoom} - 16`,
    rankSize: RANK_SIZE,
    name: { room: `(${chipRoom} - ${2 * CHIP.pad})`, gap: LINE_GAP, size: NAME.size },
  });
}

function player(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const { width } = BOXES.playerInfo;
  const x = `(var(--avatar) ? ${BESIDE} : ${FRAME.inset})`;
  const chipRoom = chipRoomOf(shape);
  const room = `(${chipRoom} - ${2 * CHIP.pad})`;
  const frame = { x: -FRAME.line, y: -FRAME.line, width: FRAME.side, height: FRAME.side };
  const rank = 'var(--ranks) and player.globalRank != null';
  const mods = playerMods(tokens, {
    filled: true,
    ...MOD,
    speed: PLAYER_SPEED,
    size: 28,
    weight: 900,
    plate: {
      type: 'rect',
      width: MOD.width,
      height: MOD.height,
      fill: platePalette(tokens).raised,
    },
  });
  const name = playerName(tokens, { x: 0, y: NAME.y, size: NAME.size, weight: 900, room });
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
              visible: '(var(--name) and player.name != null) or var(--modsUp)',
              children: [
                aloneName(name),
                nameRow({
                  mods,
                  name,
                  gap: LINE_GAP,
                  baseline: NAME.y,
                  size: NAME.size,
                  modsHeight: MOD.height,
                  width: room,
                  room,
                }),
              ],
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
              padX: 8,
              off,
              visible: `(${MODS_SHOWN}) or (${rank})`,
              children: [
                {
                  type: 'group',
                  id: 'line-row',
                  y: (CHIP.line - MOD.height) / 2,
                  hug: true,
                  layout: { direction: 'row', gap: LINE_GAP },
                  children: [
                    { ...mods, visible: MODS_IN_LINE },
                    globalRank(tokens, {
                      height: MOD.height,
                      y: 28,
                      size: RANK_SIZE,
                      globe: GLOBE,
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

const STUB = 52;
const HOLES = { count: 22, width: 7, height: 4 } as const;

const COMBO_FIGURES = { size: 96, fits: 106 } as const;
const PP_FIGURES = { size: 96, fits: 97 } as const;

function counter(tokens: SetTokens, shape: VerticalPaper, spec: VerticalCounter): StyleNode[] {
  const { off } = shape;
  const width = BOXES.combo.width - off;
  const height = BOXES.combo.height - off;
  const main = height - STUB;
  const { value, unit } = counterNumber(tokens, spec, {
    y: [98, 98],
    ...(spec.side === 'left' ? COMBO_FIGURES : PP_FIGURES),
    unitSize: 36,
  });
  const second = counterSecond(tokens, spec, { y: height - 15, size: 34, labelSize: 28 });
  return [
    paperPlate(shape, 'plate', { width, height, off }),
    {
      type: 'group',
      id: 'numbers',
      y: `${spec.second} ? 0 : ${STUB / 2}`,
      width,
      height: main,
      origin: ['50%', '50%'],
      ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
      children: [
        fittedRow({
          id: 'main-line',
          fitId: 'main-fit',
          width,
          height: main,
          room: width - 22,
          gap: 3,
          align: 'center',
          keeps: '50%',
          children: [value, { ...unit, colour: tokens.counters.unitInk ?? 'theme.accent' }],
        }),
      ],
    },
    {
      type: 'group',
      id: 'stub',
      visible: spec.second,
      width,
      height,
      children: [
        rect('stub-plate', { y: main, width, height: STUB, fill: 'theme.accent' }),
        {
          type: 'repeat',
          id: 'stub-holes',
          count: HOLES.count,
          max: HOLES.count,
          item: {
            type: 'rect',
            id: 'stub-hole',
            x: `(index + 0.5) * ${width / HOLES.count} - ${HOLES.width / 2}`,
            y: main - HOLES.height / 2,
            width: HOLES.width,
            height: HOLES.height,
            fill: shape.secondInk,
          },
        },
        fittedRow({
          id: 'second-line',
          fitId: 'second-fit',
          width,
          height,
          room: width - 28,
          gap: 10,
          align: 'center',
          keeps: '85%',
          children: [
            onChip({ ...second.label, colour: 'theme.text' }),
            onChip({ ...second.value, colour: 'theme.text' }),
          ],
        }),
      ],
    },
  ];
}

function rank(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const width = BOXES.leaderboard.width - off;
  const height = BOXES.leaderboard.height - off;
  const place = 122;
  const bar = 7;
  const gap = gapTexts(tokens, { y: 29, size: 32, unitSize: 28 });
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
        nextRow(
          height,
          [
            {
              type: 'group',
              id: 'gap-part',
              visible: GAP_KNOWN,
              children: [
                rankArrow(tokens, { x: place + 14, y: 10, width: 20, height: 17 }, shape.secondInk),
                {
                  type: 'group',
                  id: 'gap-fit',
                  x: place + 42,
                  height,
                  hug: true,
                  fitWidth: width - place - 56,
                  origin: [0, '30%'],
                  layout: { direction: 'row', gap: 2 },
                  children: [gap.value, gap.unit],
                },
              ],
            },
            {
              ...rivalName(tokens, {
                x: place + 14,
                y: 59,
                align: 'left',
                size: 28,
                weight: 700,
                room: width - place - 28,
              }),
              colour: 'theme.text',
            },
          ],
          3,
        ),
        rect('place-block', { width: place, height, fill: 'theme.accent' }),
        onChip(
          ownPlace(tokens, {
            x: place / 2,
            y: 52,
            align: 'center',
            size: 46,
            weight: 900,
            colour: 'theme.text',
            room: place - 16,
          }),
        ),
      ],
    },
    ...rankProgress(
      { x: place, y: height - bar, width: width - place, height: bar },
      platePalette(tokens).raised,
      shape.secondInk,
    ),
  ];
}

/** A ticket of four parts, the name of each on a strip in the colour of its judgement. */
function counts(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const { off } = shape;
  const width = SIDE.width - off;
  const height = SIDE.height - off;
  const cell = height / COUNTS.length;
  const strip = 34;
  return [
    paperPlate(shape, 'plate', { width, height, off }),
    ...COUNTS.flatMap((count, index): StyleNode[] => {
      const y = index * cell;
      return [
        rect(`${count.id}-strip`, {
          y,
          width,
          height: strip,
          fill: count.colour ?? platePalette(tokens).raised,
        }),
        ...countTexts(tokens, count, {
          x: width / 2,
          label: y + 27,
          value: y + strip + 45,
          size: 50,
          room: width - 10,
          labelInk: 'theme.text',
          valueInk: 'theme.text',
          flat: true,
        }).map((node, at) => (at === 0 ? onChip(node) : node)),
      ];
    }),
  ];
}

const LANES: LaneShape = { top: 0, foot: 4 };

/** Printed the other way round, light on the ink: paper would be a bright plate at this side. */
function keys(tokens: SetTokens, shape: VerticalPaper): StyleNode[] {
  const width = 'var(--lane)';
  const ink = 'theme.text';
  const paper = 'theme.surface';
  return [
    lanes('tracks', [
      rect('track', { width, height: 'var(--travel)', fill: ink }),
      rect('track-line', { width, height: 4, fill: shape.secondInk }),
    ]),
    risingPresses(LANES.top, (press) => [
      pressBar(press, {
        inset: 6,
        fill: `${press.held} ? ${QUIET_ACCENT} : mix(${paper}, ${ink}, 0.6)`,
      }),
    ]),
    lanes('keys', [
      rect('key', {
        y: 'var(--keyTop)',
        width,
        height: 'var(--keyHeight)',
        // A little of the ink: its name in paper keeps 4.5:1 on the grey paper too.
        fill: `${HELD} ? mix(${QUIET_PLATE}, ${ink}, 0.03) : ${ink}`,
      }),
      ...keyName(tokens, { colour: paper }).map((node) => onChip(node)),
    ]),
  ];
}

export function paperDrawing(shape: VerticalPaper): VerticalDrawing {
  return {
    boxes: BOXES,
    playerVars: playerVars(shape),
    describes: {
      mapInfo:
        'The title of the song on a paper plate, over its star rating and the name of the difficulty.',
      playerInfo:
        'A profile picture in a paper frame with the name, the mods and the global rank on chips beside it.',
      combo: 'The combo on a paper ticket, the highest so far on its stub while that is higher.',
      pp: 'The pp so far on a paper ticket, the pp as a full combo from here on on its stub.',
      leaderboard:
        'The place of the play on the leaderboard, how far the next place is and who holds it, on a paper plate.',
    },
    song: (tokens) => song(tokens, shape),
    player: (tokens) => player(tokens, shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) => counter(tokens, shape, spec),
    rank: (tokens) => rank(tokens, shape),
    accuracy: {
      box: ACCURACY_BOX,
      describes: 'The accuracy with the grade after it, on a sheet of paper.',
      draw: (tokens) => accuracy(tokens, shape),
    },
    counts: (tokens) => counts(tokens, shape),
    lanes: LANES,
    keys: (tokens) => keys(tokens, shape),
  };
}
