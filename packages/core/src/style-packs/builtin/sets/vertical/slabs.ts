import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { burstKeyframes, shakeAnimation, slantedBurst } from '../counters.ts';
import { PULSE_PARAM, kiaiRing, pulseScale } from '../player-info.ts';
import { inkText, plateInk, platePalette, slantedPlate } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalSlabs } from '../variant-token-types.ts';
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
  mapInfo: { x: 72, y: 236, width: 392, height: 104 },
  playerInfo: { x: 464, y: 230, width: 544, height: 168 },
  combo: { x: 200, y: 1324, width: 354, height: 182 },
  pp: { x: 556, y: 1324, width: 324, height: 182 },
  leaderboard: { x: 200, y: 1514, width: 416, height: 76 },
} as const satisfies VerticalBoxes;

const SURFACE = 'theme.surface';
const LIGHT = 'theme.text';
const UPPER = { height: 54, lean: 20 } as const;
const LOWER = { y: 60, height: 44, lean: 16 } as const;

/** A slab at (`x`, `y`): one on the `left` leans to the right of the frame's middle, and the other way. */
function slab(
  tokens: SetTokens,
  id: string,
  at: { readonly x?: number | string; readonly y?: number },
  spec: Omit<Parameters<typeof slantedPlate>[1], 'id'>,
): StyleNode {
  return { ...slantedPlate(tokens, { id, ...spec }), ...at };
}

function song(tokens: SetTokens, shape: VerticalSlabs): StyleNode[] {
  const { width } = BOXES.mapInfo;
  const ink = plateInk('var(--accent)', shape.ink);
  const stars = `(110 + 17 * max(0, length(beatmap.stars.text ?? '') - 4))`;
  const { y, height, lean } = LOWER;
  const left = `(${STARS_SHOWN} ? ${stars} - ${lean - 6} : 0)`;
  const lower = width - UPPER.lean - 6;
  return [
    slab(tokens, 'title-slab', {}, { side: 'left', width, fill: SURFACE, ...UPPER }),
    songTitle(tokens, {
      x: width / 2,
      y: 41,
      align: 'center',
      size: 40,
      weight: 900,
      room: width - 2 * UPPER.lean - 16,
      floor: 0.72,
    }),
    {
      ...slab(
        tokens,
        'difficulty-slab',
        { x: left, y },
        {
          side: 'left',
          width: `${lower} - ${left}`,
          height,
          lean,
          fill: platePalette(tokens).raised,
        },
      ),
      visible: DIFFICULTY_SHOWN,
    },
    onChip(
      songDifficulty(tokens, {
        x: `(${lower} + ${left}) / 2`,
        y: y + 33,
        align: 'center',
        size: 29,
        weight: 700,
        colour: inkText(tokens),
        room: `${lower - 20} - ${left}`,
        floor: 0.9,
        bare: true,
      }),
    ),
    {
      type: 'group',
      id: 'rating',
      visible: STARS_SHOWN,
      children: [
        slab(
          tokens,
          'stars-slab',
          { y },
          { side: 'left', width: stars, height, lean, fill: 'var(--accent)' },
        ),
        songStar(19, y + 22, 9, ink),
        onChip(songStars(tokens, { x: 32, y: y + 32, size: 28, colour: ink })),
      ],
    },
  ];
}

const PICTURE = { x: 24, y: 32, side: 104 } as const;
const SPEED_WIDTH = 80;
const MOD = { width: 52, height: LOWER.height, gap: 0, overhang: LOWER.lean - 6 } as const;
/** How far before the end of the rank's slab the mods start: plates lock into it, icons stand clear. */
const UNDER_SLAB = `(play.hasModIcons ? -4 : ${MOD.overhang})`;
const NAME = { y: 47, size: 40 } as const;
const LINE_GAP = 12;
const TEXTS = { x: 148, width: BOXES.playerInfo.width - 148 } as const;
const NAME_ROOM = TEXTS.width - 2 * UPPER.lean - 16;

/** The width of the slab of a rank of `chars` characters. */
const rankSlab = (chars: string): string => `max(164, ${chars} * 13 + 76)`;

const RANK_SIZE = 32;
/** The size a rank of seven digits comes to: its slab is narrower than its text. */
const LONG_RANK_SIZE = 28;
const PLAYER_VARS = playerFitVars({
  mods: { ...MOD, speed: SPEED_WIDTH, size: 28 },
  rankSize: LONG_RANK_SIZE,
  fits: (rank) =>
    `(var(--modsWidth) + ${rankSlab(rank.chars)} - ${UNDER_SLAB}) * var(--fit) <= ${TEXTS.width - UPPER.lean - 6}`,
  name: { room: `${NAME_ROOM}`, gap: LINE_GAP, size: NAME.size },
});

function player(tokens: SetTokens, shape: VerticalSlabs): StyleNode[] {
  const { width: whole } = BOXES.playerInfo;
  const { ring } = shape;
  const { side } = PICTURE;
  const { x } = TEXTS;
  const top = 6;
  const width = whole - x;
  const { height, lean } = LOWER;
  const rankWidth = rankSlab(RANK_LENGTH);
  const lower = width - UPPER.lean - 6;
  const modPlate = (id: string, own: number): StyleNode =>
    slantedPlate(tokens, {
      id,
      side: 'right',
      width: own + MOD.overhang,
      height,
      lean,
      fill: platePalette(tokens).raised,
    });
  const mods = playerMods(tokens, {
    filled: true,
    ...MOD,
    size: 28,
    weight: 900,
    ink: inkText(tokens),
    plate: modPlate('mod-plate', MOD.width),
    speed: { lead: 0, width: SPEED_WIDTH, plate: modPlate('mod-speed-plate', SPEED_WIDTH) },
  });
  const name = playerName(tokens, {
    x: x + width / 2,
    y: NAME.y,
    align: 'center',
    size: NAME.size,
    weight: 900,
    room: NAME_ROOM,
  });
  return [
    {
      ...slab(
        tokens,
        'name-slab',
        { x, y: top },
        { side: 'right', width, fill: SURFACE, ...UPPER },
      ),
      visible: '(var(--name) and player.name != null) or var(--modsUp)',
    },
    aloneName(name),
    nameRow({
      mods,
      name,
      gap: LINE_GAP,
      baseline: NAME.y,
      size: NAME.size,
      modsHeight: MOD.height,
      x: x + (width - NAME_ROOM) / 2,
      width: NAME_ROOM,
      room: `${NAME_ROOM}`,
      align: 'center',
    }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      x: x + UPPER.lean + 6,
      y: top + LOWER.y,
      width: lower,
      height,
      room: lower,
      gap: 0,
      keeps: '0%',
      children: [
        {
          type: 'group',
          id: 'rank-part',
          visible: 'var(--ranks) and player.globalRank != null',
          width: `${rankWidth} - ${UNDER_SLAB}`,
          height,
          children: [
            slab(
              tokens,
              'rank-slab',
              {},
              { side: 'right', width: rankWidth, height, lean, fill: LIGHT },
            ),
            fittedRow({
              id: 'rank-line',
              fitId: 'rank-fit',
              width: rankWidth,
              height,
              room: `${rankWidth} - ${2 * lean}`,
              gap: 0,
              align: 'center',
              keeps: '50%',
              children: [
                onChip(
                  globalRank(tokens, {
                    height,
                    y: 34,
                    size: RANK_SIZE,
                    ink: plateInk(LIGHT, shape.ink),
                    globe: { radius: 11, line: 4, gap: 6 },
                  }),
                ),
              ],
            }),
          ],
        },
        { ...mods, visible: MODS_IN_LINE },
      ],
    }),
    playerPicture(tokens, {
      ...PICTURE,
      radius: side / 2,
      initial: { size: 60, weight: 900 },
      edge: 8,
      scale: pulseScale(ring),
      under: [
        {
          type: 'ellipse',
          id: 'picture-ring',
          x: -ring.ring,
          y: -ring.ring,
          width: side + 2 * ring.ring,
          height: side + 2 * ring.ring,
          fill: 'theme.accent',
        },
      ],
    }),
    kiaiRing({ ...PICTURE, radius: side / 2 }, ring),
  ];
}

/** A slab on its hard shadow, `drop` px of the box being the shadow's. */
function dropped(
  tokens: SetTokens,
  shape: VerticalSlabs,
  box: { readonly width: number; readonly height: number },
  spec: { readonly side: 'left' | 'right'; readonly lean: number },
  fills: { readonly plate: string; readonly shadow: string },
): StyleNode[] {
  const { drop } = shape;
  const size = { ...spec, width: box.width - drop, height: box.height - drop };
  return [
    slab(tokens, 'plate-shadow', { x: drop, y: drop }, { ...size, fill: fills.shadow }),
    slab(tokens, 'plate', {}, { ...size, fill: fills.plate }),
  ];
}

const COMBO_FIGURES = { size: 94, fits: 94 } as const;
const PP_FIGURES = { size: 83, fits: 84 } as const;

function counter(tokens: SetTokens, shape: VerticalSlabs, spec: VerticalCounter): StyleNode[] {
  const isCombo = spec.side === 'left';
  const box = isCombo ? BOXES.combo : BOXES.pp;
  const width = box.width - shape.drop;
  const height = box.height - shape.drop;
  const lean = 30;
  const accentInk = plateInk('theme.accent', shape.ink);
  // The second panel is a plate of the accent.
  const marked = (node: StyleNode): StyleNode => (isCombo ? node : onChip(node));
  const { value, unit } = counterNumber(
    tokens,
    spec,
    isCombo
      ? {
          y: [107, 125],
          ...COMBO_FIGURES,
          unitSize: 44,
          unitInk: 'theme.accent',
          digits: 'end',
        }
      : {
          y: [104, 122],
          ...PP_FIGURES,
          unitSize: 28,
          ink: accentInk,
          unitInk: accentInk,
          digits: 'end',
        },
  );
  const second = counterSecond(tokens, spec, {
    y: height - 17,
    size: 34,
    labelSize: 28,
    digits: 'end',
    ...(isCombo ? {} : { ink: accentInk, labelInk: accentInk }),
  });
  const burst = isCombo ? shape.burst : null;
  const flat = (node: StyleNode): StyleNode => {
    if (isCombo) return node;
    const { shadow: _, ...rest } = node;
    return rest as StyleNode;
  };
  return [
    ...dropped(
      tokens,
      shape,
      box,
      { side: spec.side, lean },
      isCombo
        ? { plate: SURFACE, shadow: 'theme.accent' }
        : { plate: 'theme.accent', shadow: '#000000' },
    ),
    {
      type: 'group',
      id: 'shaken',
      width,
      height,
      ...(burst === null ? {} : { animations: [shakeAnimation(burst)] }),
      children: [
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
              room: width - 2 * lean + 8,
              gap: 4,
              align: 'center',
              keeps: '45%',
              children: [marked(value), marked(unit)],
            }),
          ],
        },
        {
          ...fittedRow({
            id: 'second',
            fitId: 'second-fit',
            width,
            height,
            room: width - 2 * lean - 8,
            gap: 10,
            align: 'center',
            keeps: '85%',
            children: [marked(flat(second.label)), marked(flat(second.value))],
          }),
          visible: spec.second,
        },
      ],
    },
    ...(burst === null
      ? []
      : [slantedBurst(burst, { width, height, lean }, tokens.counters.breakColour)]),
  ];
}

function rank(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const lean = 16;
  const from = height / 2;
  const ring = 6;
  const bar = { x: height - 4, y: height - 7, width: width - height + 4 - lean, height: 7 };
  const gap = gapTexts(tokens, { y: 31, size: 32, unitSize: 28 });
  const plate = { side: 'left', width: width - from, height, lean } as const;
  return [
    slab(tokens, 'plate', { x: from }, { ...plate, fill: SURFACE }),
    rankFlash(slab(tokens, 'flash', { x: from }, { ...plate, fill: 'theme.accent' })),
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
                rankArrow(tokens, { x: 98, y: 12, width: 20, height: 17 }, 'theme.accent'),
                {
                  type: 'group',
                  id: 'gap-fit',
                  x: 126,
                  height,
                  hug: true,
                  fitWidth: 254,
                  origin: [0, '30%'],
                  layout: { direction: 'row', gap: 2 },
                  children: [gap.value, gap.unit],
                },
              ],
            },
            rivalName(tokens, {
              x: 96,
              y: 61,
              align: 'left',
              size: 28,
              weight: 800,
              room: 290,
            }),
          ],
          3,
        ),
      ],
    },
    ...rankProgress(bar, tokens.palette.track),
    { type: 'ellipse', id: 'ring', width: height, height, fill: 'theme.accent' },
    {
      type: 'ellipse',
      id: 'ring-inside',
      x: ring,
      y: ring,
      width: height - 2 * ring,
      height: height - 2 * ring,
      fill: SURFACE,
    },
    ownPlace(tokens, {
      x: height / 2,
      y: 49,
      align: 'center',
      size: 32,
      weight: 900,
      colour: inkText(tokens),
      room: height - 2 * ring,
      flat: true,
    }),
  ];
}

/** Each count on a slab of its own, on the hard shadow of its judgement. */
function counts(tokens: SetTokens, shape: VerticalSlabs): StyleNode[] {
  const drop = shape.drop - 2;
  const lean = 10;
  const pitch = (SIDE.height + 5) / COUNTS.length;
  const width = SIDE.width - drop;
  const height = pitch - 5 - drop;
  return COUNTS.flatMap((count, index): StyleNode[] => {
    const y = index * pitch;
    const plate = { side: 'left', width, height, lean } as const;
    const shadow = count.colour ?? tokens.palette.neutral;
    return [
      slab(tokens, `${count.id}-shadow`, { x: drop, y: y + drop }, { ...plate, fill: shadow }),
      slab(tokens, `${count.id}-slab`, { y }, { ...plate, fill: SURFACE }),
      ...countTexts(tokens, count, {
        x: width / 2,
        label: y + 31,
        value: y + 75,
        size: 43,
        room: width - 2 * lean,
        flat: true,
      }),
    ];
  });
}

const LANES: LaneShape = { top: 0, foot: 6, key: { height: 50, tall: 66 } };

function keys(tokens: SetTokens): StyleNode[] {
  const { shape } = tokens.keys;
  if (shape.kind !== 'chips') throw new Error(`The ${tokens.id} set has no round keys`);
  const width = 'var(--lane)';
  const { heldScale } = shape.button;
  const lean = 7;
  return [
    lanes('tracks', [{ type: 'rect', id: 'track', width, height: 'var(--travel)', fill: SURFACE }]),
    risingPresses(LANES.top, (press) => [
      {
        type: 'polygon',
        id: 'press-bar',
        points: [
          [4, lean],
          [`${width} - 4`, 0],
          [`${width} - 4`, `max(4, ${press.height} - ${lean})`],
          [4, `max(${lean + 4}, ${press.height})`],
        ],
        fill: `${press.held} ? ${QUIET_ACCENT} : mix(theme.muted, ${SURFACE}, 0.6)`,
      },
    ]),
    lanes('keys', [
      { type: 'rect', id: 'rule', width, height: 4, fill: 'theme.accent', opacity: 0.4 },
      {
        type: 'group',
        id: 'button',
        y: 'var(--keyTop)',
        width,
        height: 'var(--keyHeight)',
        origin: ['50%', '50%'],
        scale: `${HELD} ? ${heldScale} : 1`,
        children: [
          {
            type: 'rect',
            id: 'button-ring',
            width,
            height: 'var(--keyHeight)',
            radius: `${width} / 2`,
            fill: `${HELD} ? ${QUIET_PLATE} : ${QUIET_ACCENT}`,
          },
          {
            type: 'rect',
            id: 'button-face',
            visible: `not ${HELD}`,
            x: 3,
            y: 3,
            width: `${width} - 6`,
            height: 'var(--keyHeight) - 6',
            radius: `${width} / 2 - 3`,
            fill: SURFACE,
          },
        ],
      },
      ...keyName(tokens, { colour: LIGHT }).map((node) => onChip(node, HELD)),
    ]),
  ];
}

export function slabsDrawing(shape: VerticalSlabs): VerticalDrawing {
  const cast = (tokens: SetTokens): SetTokens => ({ ...tokens, shadow: shape.textShadow });
  return {
    boxes: BOXES,
    playerVars: PLAYER_VARS,
    describes: {
      mapInfo:
        'The title of the song on a leaning slab, the star rating and the name of the difficulty on two under it.',
      playerInfo:
        'A round profile picture that pulses with the beat, the name, the global rank and the mods on leaning slabs beside it.',
      combo:
        'The combo in the largest figures on a leaning slab, the highest so far under it while that is higher.',
      pp: 'The pp so far on a leaning slab in the accent, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard in a ring, how far the next place is and who holds it on a leaning slab.',
    },
    playerParams: [PULSE_PARAM],
    comboKeyframes: burstKeyframes(shape.burst),
    song: (tokens) => song(cast(tokens), shape),
    player: (tokens) => player(cast(tokens), shape),
    comboFigures: COMBO_FIGURES,
    counter: (tokens, spec) => counter(cast(tokens), shape, spec),
    rank: (tokens) => rank(cast(tokens)),
    counts: (tokens) => counts(tokens, shape),
    lanes: LANES,
    keys,
  };
}
