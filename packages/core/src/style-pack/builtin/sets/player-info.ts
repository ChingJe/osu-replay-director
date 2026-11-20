import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** The picture's side, and where it stands: its middle is the box's middle line. */
const AVATAR = { x: 158, y: 6, side: 64, radius: 4 } as const;
/** The gap between the picture and the ranks either side of it. */
const RANK_GAP = 12;
/** The middle line of the ranks, and of the name. */
const RANK_Y = 14;
const NAME_Y = 90;

/** A small tag (the country code): a plate and its text, `width` by 16. */
function countryTag(tokens: SetTokens): StyleNode {
  return {
    type: 'group',
    id: 'country',
    visible: 'var(--country) and player.country != null',
    y: RANK_Y - 8,
    width: 26,
    height: 16,
    children: [
      { type: 'rect', id: 'tag', width: 26, height: 16, radius: 2, fill: '#2a2d31' },
      setText(tokens, {
        id: 'code',
        text: '{player.country}',
        x: 13,
        y: 8.5,
        align: 'center',
        size: 11,
        weight: 800,
        colour: '#dddddd',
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
  const centre = AVATAR.x + AVATAR.side / 2;
  const left = AVATAR.x - RANK_GAP;
  const right = AVATAR.x + AVATAR.side + RANK_GAP;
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
            x: AVATAR.x,
            y: AVATAR.y,
            width: AVATAR.side,
            height: AVATAR.side,
            origin: ['50%', '50%'],
            animations: [{ keyframes: 'shake', on: 'miss', duration: '300ms', easing: 'ease-out' }],
            children: [
              {
                type: 'rect',
                id: 'stand-in',
                visible: 'player.avatar == null',
                width: AVATAR.side,
                height: AVATAR.side,
                radius: AVATAR.radius,
                fill: '#3c4148',
              },
              setText(tokens, {
                id: 'initial',
                text: "{initial(player.name) ?? '?'}",
                visible: 'player.avatar == null',
                x: AVATAR.side / 2,
                y: AVATAR.side / 2,
                align: 'center',
                size: 34,
                weight: 900,
                colour: '#d0d4d8',
              }),
              {
                type: 'image',
                id: 'picture',
                src: 'player.avatar',
                fit: 'cover',
                width: AVATAR.side,
                height: AVATAR.side,
                radius: AVATAR.radius,
              },
            ],
          },
          setText(tokens, {
            id: 'name',
            text: '{ellipsis(player.name, 18)}',
            visible: 'var(--name) and player.name != null',
            x: centre,
            y: NAME_Y,
            align: 'center',
            size: 22,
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
                y: RANK_Y,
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
              ...globeMark(right + 9, RANK_Y),
              setText(tokens, {
                id: 'global-number',
                text: "{'#' + thousands(player.globalRank)}",
                x: right + 28,
                y: RANK_Y,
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
