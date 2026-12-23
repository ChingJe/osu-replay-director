/**
 * Leaning slabs on hard shadows: the song and the player face each other across a round picture
 * that pulses with the beat, the combo is the largest and shakes when it breaks.
 */

import type { StyleNode } from '../../../types.ts';
import { burstFrame, burstKeyframes, shakeAnimation } from '../counters.ts';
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

const BOXES = {
  mapInfo: { x: 96, y: 212, width: 360, height: 104 },
  playerInfo: { x: 456, y: 206, width: 528, height: 168 },
  combo: { x: 120, y: 1353, width: 500, height: 158 },
  pp: { x: 632, y: 1369, width: 328, height: 136 },
  leaderboard: { x: 120, y: 1517, width: 560, height: 80 },
} as const satisfies VerticalBoxes;

const SURFACE = 'theme.surface';
const LIGHT = 'theme.text';
/** The upper slabs of the song and the player, and the lower ones under them. */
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
  const stars = `(132 + 18 * max(0, length(beatmap.stars.text ?? '') - 4))`;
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
    songDifficulty(tokens, {
      x: `(${lower} + ${left}) / 2`,
      y: y + 33,
      align: 'center',
      size: 29,
      weight: 800,
      colour: inkText(tokens),
      room: `${lower - 2 * lean} - ${left}`,
      floor: 0.97,
      bare: true,
    }),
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
        songStar(29, y + 22, 12, ink),
        songStars(tokens, { x: 46, y: y + 33, size: 32, colour: ink }),
      ],
    },
  ];
}

const PICTURE = { x: 28, y: 28, side: 112 } as const;
const MOD = { width: 56, height: LOWER.height, gap: 0, overhang: LOWER.lean - 6 } as const;

function player(tokens: SetTokens, shape: VerticalSlabs): StyleNode[] {
  const { width: whole } = BOXES.playerInfo;
  const { ring } = shape;
  const { side } = PICTURE;
  const x = 164;
  const top = 6;
  const width = whole - x;
  const { height, lean } = LOWER;
  const rankWidth = `max(164, ${RANK_LENGTH} * 13 + 82)`;
  const lower = width - UPPER.lean - 6;
  return [
    {
      ...slab(
        tokens,
        'name-slab',
        { x, y: top },
        { side: 'right', width, fill: SURFACE, ...UPPER },
      ),
      visible: 'var(--name) and player.name != null',
    },
    playerName(tokens, {
      x: x + width / 2,
      y: top + 41,
      align: 'center',
      size: 40,
      weight: 900,
      room: width - 2 * UPPER.lean - 16,
    }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      x: x + UPPER.lean + 6,
      y: top + LOWER.y,
      width: lower,
      height,
      room: lower - MOD.overhang,
      gap: 0,
      keeps: '0%',
      children: [
        {
          type: 'group',
          id: 'rank-part',
          visible: 'var(--ranks) and player.globalRank != null',
          width: `${rankWidth} - ${MOD.overhang}`,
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
              room: `${rankWidth} - ${2 * lean + 6}`,
              gap: 0,
              align: 'center',
              keeps: '50%',
              children: [
                globalRank(tokens, {
                  height,
                  y: 34,
                  size: 32,
                  ink: plateInk(LIGHT, shape.ink),
                  globe: { radius: 11, line: 4, gap: 6 },
                }),
              ],
            }),
          ],
        },
        playerMods(tokens, {
          ...MOD,
          size: 28,
          weight: 900,
          ink: inkText(tokens),
          plate: slantedPlate(tokens, {
            id: 'mod-plate',
            side: 'right',
            width: MOD.width + MOD.overhang,
            height,
            lean,
            fill: platePalette(tokens).raised,
          }),
        }),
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

/** A number over a second line on a slab, larger for the combo; the pp is on the accent. */
function counter(tokens: SetTokens, shape: VerticalSlabs, spec: VerticalCounter): StyleNode[] {
  const isCombo = spec.side === 'left';
  const box = isCombo ? BOXES.combo : BOXES.pp;
  const width = box.width - shape.drop;
  const height = box.height - shape.drop;
  const lean = isCombo ? 40 : 34;
  const accentInk = plateInk('theme.accent', shape.ink);
  const { value, unit } = counterNumber(
    tokens,
    spec,
    isCombo
      ? {
          y: `${spec.second} ? 101 : 117`,
          size: 112,
          unitSize: 72,
          unitInk: 'theme.accent',
          digits: 'end',
        }
      : {
          y: `${spec.second} ? 82 : 97`,
          size: 88,
          unitSize: 42,
          ink: accentInk,
          unitInk: accentInk,
          digits: 'end',
        },
  );
  const second = counterSecond(tokens, spec, {
    y: height - (isCombo ? 11 : 13),
    size: 32,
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
              room: width - 2 * lean - 24,
              gap: 4,
              align: 'center',
              keeps: '45%',
              children: [value, unit],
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
            children: [flat(second.label), flat(second.value)],
          }),
          visible: spec.second,
        },
      ],
    },
    ...(burst === null ? [] : [burstFrame(burst, box, tokens.counters.breakColour)]),
  ];
}

/** The place in a ring at the end of a slab with the gap to the next place and who holds it. */
function rank(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.leaderboard;
  const lean = 22;
  const from = height / 2;
  const ring = 6;
  const bar = { x: height - 4, y: height - 8, width: width - height + 4 - lean, height: 8 };
  const gap = gapTexts(tokens, { y: 50, size: 42, unitSize: 28 });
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
        nextRow(48, [
          {
            type: 'group',
            id: 'gap-part',
            visible: GAP_KNOWN,
            children: [
              rankArrow(tokens, { x: 98, y: 26, width: 24, height: 20 }, 'theme.accent'),
              {
                type: 'group',
                id: 'gap-fit',
                x: 134,
                height,
                hug: true,
                fitWidth: 142,
                origin: [0, '60%'],
                layout: { direction: 'row', gap: 2 },
                children: [gap.value, gap.unit],
              },
            ],
          },
          rivalName(tokens, {
            x: width - lean - 12,
            y: 48,
            align: 'right',
            size: 36,
            weight: 800,
            room: 232,
          }),
        ]),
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
      y: 51,
      align: 'center',
      size: 32,
      weight: 900,
      colour: inkText(tokens),
      room: height - 2 * ring,
      flat: true,
    }),
  ];
}

export function slabsDrawing(shape: VerticalSlabs): VerticalDrawing {
  const cast = (tokens: SetTokens): SetTokens => ({ ...tokens, shadow: shape.textShadow });
  return {
    boxes: BOXES,
    describes: {
      mapInfo:
        'The title of the song on a leaning slab, the star rating and the name of the difficulty on two under it.',
      playerInfo:
        'A round profile picture that pulses with the beat, the name, the global rank and the mods on leaning slabs beside it.',
      combo:
        'The combo in the largest figures on a leaning slab, the highest combo so far under it.',
      pp: 'The pp so far on a leaning slab in the accent, the pp as a full combo from here on under it.',
      leaderboard:
        'The place of the play on the leaderboard in a ring, how far the next place is and who holds it on a leaning slab.',
    },
    playerParams: [PULSE_PARAM],
    comboKeyframes: burstKeyframes(shape.burst),
    song: (tokens) => song(cast(tokens), shape),
    player: (tokens) => player(cast(tokens), shape),
    counter: (tokens, spec) => counter(cast(tokens), shape, spec),
    rank: (tokens) => rank(cast(tokens)),
  };
}
