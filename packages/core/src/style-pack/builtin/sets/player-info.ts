import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, standInPicture } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** A small tag (the country code): a plate and its text, `width` by 16. */
function countryTag(tokens: SetTokens): StyleNode {
  const { rankY, tag } = tokens.playerInfo;
  return {
    type: 'group',
    id: 'country',
    visible: 'var(--country) and player.country != null',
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
        fill: tokens.palette.raised,
      },
      setText(tokens, {
        id: 'code',
        text: '{player.country}',
        x: tag.width / 2,
        y: tag.height / 2 + 0.5,
        align: 'center',
        size: tag.codeSize,
        weight: 800,
        colour: tokens.palette.smallInk,
      }),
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

/**
 * The player at the top centre: a square profile picture (the initial on a plate while there is
 * none) that shakes on a miss, the name under it, the country rank and the country code to its
 * left and the global rank to its right. Without the osu! API only the initial and the name show.
 */
export function playerInfoSet(tokens: SetTokens): StylePackManifest {
  const { avatar, rankGap, rankY, nameY, nameSize, initialSize } = tokens.playerInfo;
  const centre = avatar.x + avatar.side / 2;
  const left = avatar.x - rankGap;
  const right = avatar.x + avatar.side + rankGap;
  return setManifest(tokens, 'playerInfo', {
    description: 'A square profile picture with the name under it and the ranks either side.',
    ...boxAndPlace('playerInfo'),
    params: [
      { key: 'avatar', kind: 'boolean', label: 'Profile picture', default: true },
      { key: 'name', kind: 'boolean', label: 'Name', default: true },
      { key: 'ranks', kind: 'boolean', label: 'Ranks', default: true },
      {
        key: 'country',
        kind: 'boolean',
        label: 'Country code',
        default: true,
        enabledIf: 'var(--ranks)',
      },
      { key: 'shake', kind: 'boolean', label: 'Shake on a miss', default: true },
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
            animations: [{ keyframes: 'shake', on: 'miss', duration: '300ms', easing: 'ease-out' }],
            children: standInPicture({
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
                weight: 900,
                colour: tokens.palette.standInInk,
              }),
            }),
          },
          setText(tokens, {
            id: 'name',
            text: '{ellipsis(player.name, 18)}',
            visible: 'var(--name) and player.name != null',
            x: centre,
            y: nameY,
            align: 'center',
            size: nameSize,
            weight: 700,
          }),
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
                weight: 700,
              }),
              countryTag(tokens),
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
                weight: 700,
              }),
            ],
          },
        ],
      },
    ],
  });
}
