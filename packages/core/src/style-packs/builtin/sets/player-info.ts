import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY, onChip, standInPicture } from '../shared.ts';
import { brackets } from '../bracket-draw.ts';
import { bracketRanks } from './bracket-player-info.ts';
import { cutAvatarFrame, cutName, cutRanks } from './cut-player-info.ts';
import { countryAsParam } from '../flag-draw.ts';
import type { FlagUnit } from '../flag-draw.ts';
import {
  CODE_ON,
  FLAG_ON,
  flagAt,
  playerFlag,
  ringFlagRank,
  roomBeside,
} from './flag-player-info.ts';
import { boxAndPlace } from './geometry.ts';
import { paperAvatarChildren, paperPlayerNodes } from './paper-player-info.ts';
import {
  baselineDrop,
  displayFace,
  platePalette,
  setLabel,
  setManifest,
  setText,
  slantedPlate,
} from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type {
  PlayerBlocks,
  PlayerInfoTokens,
  PlayerPlain,
  PlayerRing,
  PlayerStacked,
} from './player-token-types.ts';

/** A small tag (the country code): a plate and its text, `width` by 16. */
function countryTag(tokens: SetTokens, shape: PlayerPlain): StyleNode {
  const { rankY, tag } = shape;
  return {
    type: 'group',
    id: 'country',
    visible: CODE_ON,
    y: rankY - tag.height / 2,
    width: tag.width,
    height: tag.height,
    children: [
      {
        type: 'rect',
        id: 'tag',
        width: tag.width,
        height: tag.height,
        radius: tag.radius,
        fill: platePalette(tokens).raised,
      },
      onChip(
        setText(tokens, {
          id: 'code',
          text: '{player.country}',
          x: tag.width / 2,
          y: tag.height / 2 + 0.5,
          align: 'center',
          size: tag.codeSize,
          weight: 800,
          colour: platePalette(tokens).smallInk,
        }),
      ),
    ],
  };
}

/** The ring-and-dot mark before the global rank, centred on (`x`, `y`). */
function globeMark(x: number, y: number): StyleNode[] {
  return [
    {
      type: 'ellipse',
      id: 'globe-ring',
      x: x - 9,
      y: y - 9,
      width: 18,
      height: 18,
      stroke: { width: 3, colour: 'theme.text' },
    },
    {
      type: 'ellipse',
      id: 'globe-dot',
      x: x - 3,
      y: y - 3,
      width: 6,
      height: 6,
      fill: 'theme.text',
    },
  ];
}

/** What the ranks are made of and where they stand; the geometry of the player's picture. */
interface Frame {
  /** The picture's frame (the picture itself when there is none): its left and right edges. */
  readonly left: number;
  readonly right: number;
}

/** The ranks of a set without blocks: the country rank and its tag to the picture's left, the global rank to its right. */
function plainRanks(tokens: SetTokens, shape: PlayerPlain, frame: Frame): StyleNode[] {
  const { rankY } = shape;
  const left = frame.left - shape.rankGap;
  const right = frame.right + shape.rankGap;
  const flag = playerFlag(tokens);
  return [
    {
      // The country rank ends at the picture: its number, then the code, run from the right.
      type: 'group',
      id: 'country-rank',
      visible: 'var(--ranks) and player.countryRank != null',
      width: left,
      layout: { direction: 'row', gap: 6, align: 'end' },
      children: [
        setText(tokens, {
          id: 'country-number',
          text: "{'#' + thousands(player.countryRank)}",
          y: rankY,
          align: 'right',
          size: tokens.ramp.secondary,
          weight: tokens.numberWeight,
          // What lies left of the tag or the flag, less a margin at the box's edge.
          maxWidth: roomBeside(flag, left - 6 - 4, left - shape.tag.width - 6 - 4),
          shrink: 'both',
        }),
        countryTag(tokens, shape),
        flagAt(flag, rankY),
      ],
    },
    {
      type: 'group',
      id: 'global-rank',
      visible: 'var(--ranks) and player.globalRank != null',
      children: [
        ...globeMark(right + 9, rankY),
        setText(tokens, {
          id: 'global-number',
          text: "{'#' + thousands(player.globalRank)}",
          x: right + 28,
          y: rankY,
          size: tokens.ramp.secondary,
          weight: tokens.numberWeight,
          // What lies right of the globe mark, less a margin at the box's edge.
          maxWidth: boxAndPlace('playerInfo').box.width - (right + 28) - 4,
          shrink: 'both',
        }),
      ],
    },
  ];
}

/** A rank on a raised block of its own: its number and a small label after it, centred. */
function rankBlock(
  tokens: SetTokens,
  shape: PlayerBlocks,
  spec: {
    readonly id: string;
    readonly x: number;
    readonly visible: string;
    readonly number: string;
    readonly label: string;
    readonly labelVisible?: string;
    /** The most the label may be wide: its text is squeezed to it, and the number gets the rest. */
    readonly labelWidth: number;
    /** A flag that stands where the label does, when it is drawn. */
    readonly flag?: FlagUnit;
  },
): StyleNode {
  const { width, y, height, gap, pad } = shape.rank;
  const middle = y + height / 2;
  const { secondary, label } = tokens.ramp;
  // A rank above 99,999 is the usual case, so the number is squeezed to what the label leaves of
  // the block rather than left to overhang it.
  const numberWidth = width - 2 * pad - gap - spec.labelWidth;
  const { flag } = spec;
  // Both texts stand on the block.
  return onChip({
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    children: [
      {
        type: 'rect',
        id: `${spec.id}-block`,
        x: spec.x,
        y,
        width,
        height,
        fill: platePalette(tokens).raised,
      },
      {
        type: 'group',
        id: `${spec.id}-line`,
        x: spec.x,
        width,
        layout: { direction: 'row', gap, align: 'center' },
        children: [
          setText(tokens, {
            id: `${spec.id}-number`,
            text: spec.number,
            y: middle,
            size: secondary,
            weight: tokens.numberWeight,
            maxWidth:
              flag === undefined
                ? numberWidth
                : roomBeside(flag, width - 2 * pad - gap, numberWidth),
            shrink: 'both',
          }),
          setLabel(tokens, {
            id: `${spec.id}-label`,
            text: spec.label,
            fitsSpacing: true,
            y: middle + baselineDrop(secondary, label),
            maxWidth: spec.labelWidth,
            ...(spec.labelVisible === undefined ? {} : { visible: spec.labelVisible }),
          }),
          ...(flag === undefined ? [] : [flagAt(flag, middle)]),
        ],
      },
    ],
  });
}

/** The ranks of a set with blocks: a raised block either side of the picture's frame. */
function blockRanks(tokens: SetTokens, shape: PlayerBlocks, frame: Frame): StyleNode[] {
  const gap = shape.rankGap;
  return [
    rankBlock(tokens, shape, {
      id: 'country-rank',
      x: frame.left - gap - shape.rank.width,
      visible: 'var(--ranks) and player.countryRank != null',
      number: "{'#' + thousands(player.countryRank)}",
      label: '{player.country}',
      labelWidth: shape.rank.labels.country,
      labelVisible: CODE_ON,
      flag: playerFlag(tokens),
    }),
    rankBlock(tokens, shape, {
      id: 'global-rank',
      x: frame.right + gap,
      visible: 'var(--ranks) and player.globalRank != null',
      number: "{'#' + thousands(player.globalRank)}",
      label: 'Global',
      labelWidth: shape.rank.labels.global,
    }),
  ];
}

/** One rank of a set with labels: its label over its number, centred on `x`. */
function stackedRank(
  tokens: SetTokens,
  shape: PlayerStacked,
  spec: {
    readonly id: string;
    readonly x: number;
    readonly visible: string;
    readonly label: string;
    readonly number: string;
    /** A flag that stands before the number, when it is drawn. */
    readonly flag?: FlagUnit;
  },
): StyleNode {
  const { flag } = spec;
  const number = (id: string): StyleNode =>
    setText(tokens, {
      id,
      text: spec.number,
      y: shape.numberY,
      size: shape.numberSize,
      weight: tokens.numberWeight,
      shrink: 'both',
    });
  // What lies between the picture and the end of the box, less a margin, is the room a rank has.
  const room = 2 * (shape.offset - tokens.playerInfo.avatar.side / 2 - 8);
  return {
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    children: [
      setLabel(tokens, {
        id: `${spec.id}-label`,
        text: spec.label,
        x: spec.x,
        y: shape.labelY,
        align: 'center',
        maxWidth: room,
      }),
      {
        ...number(`${spec.id}-number`),
        x: spec.x,
        align: 'center',
        maxWidth: room,
        ...(flag === undefined ? {} : { visible: `not (${FLAG_ON})` }),
      },
      ...(flag === undefined
        ? []
        : [
            {
              type: 'group',
              id: `${spec.id}-flag-line`,
              visible: FLAG_ON,
              x: spec.x - room / 2,
              width: room,
              layout: { direction: 'row', gap: 8, align: 'center' },
              children: [
                flagAt(flag, shape.numberY + 1),
                { ...number(`${spec.id}-flag-number`), maxWidth: `${room - 8} - (${flag.width})` },
              ],
            } satisfies StyleNode,
          ]),
    ],
  };
}

/** The ranks of a set with labels: each under its name, either side of the picture. */
function stackedRanks(tokens: SetTokens, shape: PlayerStacked, centre: number): StyleNode[] {
  return [
    stackedRank(tokens, shape, {
      id: 'country-rank',
      x: centre - shape.offset,
      visible: 'var(--ranks) and player.countryRank != null',
      label: `Country{${CODE_ON} ? ' · ' + player.country : ''}`,
      number: "{'#' + thousands(player.countryRank)}",
      flag: playerFlag(tokens),
    }),
    stackedRank(tokens, shape, {
      id: 'global-rank',
      x: centre + shape.offset,
      visible: 'var(--ranks) and player.globalRank != null',
      label: 'Global',
      number: "{'#' + thousands(player.globalRank)}",
    }),
  ];
}

/** One rank of a set with rings: its number (and the country code) on a slanted light block `x` from the box's left. */
function ringRank(
  tokens: SetTokens,
  shape: PlayerRing,
  spec: {
    readonly id: string;
    readonly x: number;
    readonly visible: string;
    readonly text: string;
  },
): StyleNode {
  const { width, height, y, lean, size } = shape.rank;
  return {
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    x: spec.x,
    y: y - height / 2,
    width,
    height,
    children: [
      slantedPlate(tokens, {
        id: `${spec.id}-block`,
        side: 'left',
        width,
        height,
        fill: 'theme.text',
        lean,
      }),
      onChip(
        setText(tokens, {
          id: `${spec.id}-text`,
          text: spec.text,
          x: width / 2,
          y: height / 2 + 0.5,
          align: 'center',
          size,
          weight: 900,
          colour: platePalette(tokens).onLight,
          maxWidth: width - 2 * lean - 6,
          shrink: 'both',
          shadow: false,
        }),
      ),
    ],
  };
}

/** The ranks of a set with rings: a light block at either end of the box, the country's with its code. */
function ringRanks(tokens: SetTokens, shape: PlayerRing, boxWidth: number): StyleNode[] {
  const ranked = 'var(--ranks) and player.countryRank != null';
  const number = "{'#' + thousands(player.countryRank)}";
  return [
    ringRank(tokens, shape, {
      id: 'country-rank',
      x: shape.rank.edge,
      visible: `${ranked} and not (${FLAG_ON})`,
      text: `{'#' + thousands(player.countryRank) + (${CODE_ON} ? ' ' + player.country : '')}`,
    }),
    ringFlagRank(tokens, shape, { visible: `${ranked} and ${FLAG_ON}`, text: number }),
    ringRank(tokens, shape, {
      id: 'global-rank',
      x: boxWidth - shape.rank.edge - shape.rank.width,
      visible: 'var(--ranks) and player.globalRank != null',
      text: "{'#' + thousands(player.globalRank)}",
    }),
  ];
}

export const PULSE_PARAM: StyleParam = {
  key: 'pulse',
  kind: 'boolean',
  label: 'Pulse with the beat',
  default: true,
};

/**
 * The picture's size while it pulses: it starts `pulse` larger on every beat and settles back
 * before the next. No value of the beat (before the first red line), or the option off, is 1.
 */
export function pulseScale(shape: PlayerRing): string {
  return `var(--pulse) and beat.phase != null ? 1 + ${shape.pulse} * (1 - beat.phase) : 1`;
}

/**
 * The outer ring of a kiai section: it starts `kiaiGap` px outside the picture's ring on every beat,
 * grows by the tokens' share over the beat and fades out as it does; it shows only in kiai.
 */
export function kiaiRing(avatar: PlayerInfoTokens['avatar'], shape: PlayerRing): StyleNode {
  // A ring is drawn inside its box, so the box is the ring's outer edge.
  const side = 2 * (avatar.side / 2 + shape.ring + shape.kiaiGap + shape.kiaiRing);
  const middle = avatar.side / 2;
  return {
    type: 'ellipse',
    id: 'kiai-ring',
    visible: 'var(--avatar) and var(--pulse) and kiai and beat.phase != null',
    x: avatar.x + middle - side / 2,
    y: avatar.y + middle - side / 2,
    width: side,
    height: side,
    origin: ['50%', '50%'],
    scale: `1 + ${shape.kiaiGrowth} * beat.phase`,
    opacity: '1 - beat.phase',
    stroke: { width: shape.kiaiRing, colour: 'theme.accent' },
  };
}

/** The ranks beside the picture, drawn the way the set's shape says. */
function ranks(tokens: SetTokens, frame: Frame, centre: number): StyleNode[] {
  const { shape } = tokens.playerInfo;
  switch (shape.kind) {
    case 'plain':
      return plainRanks(tokens, shape, frame);
    case 'stacked':
      return stackedRanks(tokens, shape, centre);
    case 'ring':
      return ringRanks(tokens, shape, boxAndPlace('playerInfo').box.width);
    case 'blocks':
      return blockRanks(tokens, shape, frame);
    case 'paper':
      return paperPlayerNodes(tokens, shape, boxAndPlace('playerInfo').box.width);
    case 'bracket':
      return bracketRanks(tokens, shape);
    case 'cut':
      return cutRanks(tokens, shape);
  }
}

/**
 * The player at the top centre: a square profile picture (the initial on a plate while there is
 * none) that shakes on a miss, the name under it, the country rank and the country code to its
 * left and the global rank to its right. Without the osu! API only the initial and the name show.
 * With blocks the picture has a frame and a bar under it, the name a block and the ranks blocks.
 */
export function playerInfoSet(tokens: SetTokens): StylePackManifest {
  const { avatar, nameY, nameSize, nameWeight, initialSize, initialWeight, shape } =
    tokens.playerInfo;
  const centre = avatar.x + avatar.side / 2;
  const pad = shape.kind === 'blocks' ? shape.pad : 0;
  const cutShape = shape.kind === 'cut' ? shape : null;
  const frame: Frame = { left: avatar.x - pad, right: avatar.x + avatar.side + pad };
  const generalName = (): StyleNode =>
    setText(tokens, {
      id: 'name',
      text: '{ellipsis(player.name, 18)}',
      ...(shape.kind !== 'blocks' && shape.kind !== 'cut'
        ? { visible: 'var(--name) and player.name != null' }
        : {}),
      x: centre,
      y: nameY,
      align: 'center',
      size: nameSize,
      weight: nameWeight,
      ...(tokens.capitals ? { uppercase: true } : {}),
      ...displayFace(tokens),
      ...(shape.kind === 'bracket'
        ? {
            font: 'theme.body' as const,
            letterSpacing: shape.nameSpacing,
            maxWidth: boxAndPlace('playerInfo').box.width - 20,
            shrink: 'both' as const,
          }
        : {}),
    });
  return setManifest(tokens, 'playerInfo', {
    description:
      shape.kind === 'paper'
        ? 'A profile picture on paper with the name on a paper chip under it and the ranks on chips either side.'
        : 'A square profile picture with the name under it and the ranks either side.',
    ...boxAndPlace('playerInfo'),
    params: [
      { key: 'avatar', kind: 'boolean', label: 'Profile picture', default: true },
      { key: 'name', kind: 'boolean', label: 'Name', default: true },
      { key: 'ranks', kind: 'boolean', label: 'Ranks', default: true },
      {
        key: 'country',
        kind: 'boolean',
        label: 'Country',
        default: true,
        enabledIf: 'var(--ranks)',
      },
      countryAsParam(tokens.id === 'hairline' ? 'code' : 'flag', 'var(--ranks) and var(--country)'),
      { key: 'shake', kind: 'boolean', label: 'Shake on a miss', default: true },
      ...(shape.kind === 'ring' ? [PULSE_PARAM] : []),
    ],
    keyframes: {
      shake: {
        '20%': { rotate: 'var(--shake) ? -8 : 0' },
        '50%': { rotate: 'var(--shake) ? 6 : 0' },
        '80%': { rotate: 'var(--shake) ? -3 : 0' },
      },
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: [
          {
            type: 'group',
            id: 'avatar',
            visible: 'var(--avatar)',
            x: avatar.x,
            y: avatar.y,
            width: avatar.side,
            height: avatar.side,
            origin: ['50%', '50%'],
            ...(shape.kind === 'ring' ? { scale: pulseScale(shape) } : {}),
            animations: [{ keyframes: 'shake', on: 'miss', duration: '300ms', easing: 'ease-out' }],
            children:
              shape.kind === 'paper'
                ? paperAvatarChildren(tokens, shape)
                : [
                    ...(cutShape === null ? [] : cutAvatarFrame(cutShape, avatar.side)),
                    ...(shape.kind !== 'blocks'
                      ? []
                      : [
                          {
                            type: 'rect',
                            id: 'frame',
                            x: -pad,
                            y: -pad,
                            width: avatar.side + 2 * pad,
                            height: avatar.side + 2 * pad,
                            fill: 'theme.surface',
                          } satisfies StyleNode,
                        ]),
                    ...standInPicture({
                      avatar: 'player.avatar',
                      side: avatar.side,
                      radius: avatar.radius,
                      fill: tokens.palette.standIn,
                      pictureId: 'picture',
                      initial: setText(tokens, {
                        id: 'initial',
                        text: "{initial(player.name) ?? '?'}",
                        visible: 'player.avatar == null',
                        x: avatar.side / 2,
                        y: avatar.side / 2,
                        align: 'center',
                        size: initialSize,
                        weight: initialWeight,
                        colour: tokens.palette.standInInk,
                      }),
                    }),
                    ...(shape.kind === 'ring'
                      ? [
                          {
                            type: 'ellipse',
                            id: 'ring',
                            // The ring is drawn inside its box: the box is its outer edge, around the picture.
                            x: -shape.ring,
                            y: -shape.ring,
                            width: avatar.side + 2 * shape.ring,
                            height: avatar.side + 2 * shape.ring,
                            stroke: { width: shape.ring, colour: 'theme.accent' },
                          } satisfies StyleNode,
                        ]
                      : []),
                    ...(shape.kind === 'bracket'
                      ? [
                          brackets('frame', {
                            x: -shape.frame.offset,
                            y: -shape.frame.offset,
                            width: avatar.side + 2 * shape.frame.offset,
                            height: avatar.side + 2 * shape.frame.offset,
                            arm: shape.frame.arm,
                          }),
                        ]
                      : []),
                  ],
          },
          ...(shape.kind === 'ring' ? [kiaiRing(avatar, shape)] : []),
          ...(shape.kind === 'paper'
            ? []
            : cutShape !== null
              ? [
                  cutName(cutShape, {
                    ...setText(tokens, {
                      id: 'name',
                      text: '{ellipsis(player.name, 18)}',
                      x: 0,
                      y: cutShape.name.height / 2,
                      align: 'left',
                      font: 'theme.body',
                      size: cutShape.name.size,
                      weight: cutShape.name.weight,
                      maxWidth: cutShape.name.maxWidth,
                      shrink: 'both',
                    }),
                  }),
                ]
              : shape.kind !== 'blocks'
                ? [generalName()]
                : [
                    {
                      type: 'rect',
                      id: 'bar',
                      visible: 'var(--avatar)',
                      x: frame.left,
                      y: avatar.y + avatar.side + pad,
                      width: frame.right - frame.left,
                      height: shape.bar,
                      fill: 'theme.accent',
                    } satisfies StyleNode,
                    {
                      type: 'group',
                      id: 'name-block',
                      visible: 'var(--name) and player.name != null',
                      children: [
                        {
                          type: 'rect',
                          id: 'name-plate',
                          x: centre - shape.name.width / 2,
                          y: nameY - shape.name.height / 2,
                          width: shape.name.width,
                          height: shape.name.height,
                          fill: 'theme.surface',
                        } satisfies StyleNode,
                        { ...generalName(), maxWidth: shape.name.width - 16 },
                      ],
                    },
                  ]),
          ...ranks(tokens, frame, centre),
        ],
      },
    ],
  });
}
