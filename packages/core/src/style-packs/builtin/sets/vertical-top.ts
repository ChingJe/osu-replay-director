/** The song and the player at the top of a vertical video. */

import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';
import type { StyleNode, StylePackManifest } from '../../types.ts';
import {
  ACCENT_PARAM,
  READY,
  SHOW_MODS_PARAM,
  oneLine,
  standInPicture,
  starPoints,
} from '../shared.ts';
import { platePalette, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { VerticalPlain } from './variant-token-types.ts';
import { VERTICAL, VERTICAL_BOXES, onBaseline, verticalPlace } from './vertical-geometry.ts';

const SONG_WIDTH = VERTICAL_BOXES.mapInfo.width;
const STAR = { radius: 14, numberX: 34, size: 32, gap: 12 } as const;

const STARS_SHOWN = 'var(--stars) and beatmap.stars.text != null';
/** At most 0.7 of the size to a character. */
const STARS_WIDTH = `(${STARS_SHOWN} ? ${STAR.numberX + STAR.gap} + length(beatmap.stars.text ?? '') * ${STAR.size * 0.7} : 0)`;

/** The song: its title over its star rating and the name of its difficulty. */
export function verticalSong(tokens: SetTokens): StylePackManifest {
  return setManifest(
    tokens,
    'mapInfo',
    {
      description: 'The title of the song over its star rating and the name of the difficulty.',
      ...verticalPlace('mapInfo'),
      params: [
        ACCENT_PARAM,
        { key: 'stars', kind: 'boolean', label: 'Star rating', default: true },
        { key: 'difficulty', kind: 'boolean', label: 'Difficulty name', default: true },
      ],
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children: [
            onBaseline(
              setText(tokens, {
                id: 'title',
                text: "{beatmap.title ?? ''}",
                y: 46,
                font: 'theme.display',
                size: 44,
                weight: 800,
                ...oneLine(SONG_WIDTH, 0.68),
              }),
            ),
            {
              type: 'group',
              id: 'rating',
              visible: STARS_SHOWN,
              children: [
                {
                  type: 'polygon',
                  id: 'star',
                  x: STAR.radius,
                  y: 84,
                  points: starPoints(STAR.radius),
                  fill: 'var(--accent)',
                },
                onBaseline(
                  setText(tokens, {
                    id: 'stars',
                    text: '{beatmap.stars.text}',
                    x: STAR.numberX,
                    y: 95,
                    size: STAR.size,
                    weight: tokens.numberWeight,
                  }),
                ),
              ],
            },
            onBaseline(
              setText(tokens, {
                id: 'difficulty',
                visible: "var(--difficulty) and (beatmap.version ?? '') != ''",
                text: '[{beatmap.version}]',
                x: STARS_WIDTH,
                y: 95,
                font: 'theme.body',
                size: 29,
                weight: 700,
                colour: tokens.palette.neutral,
                ...oneLine(`${SONG_WIDTH} - ${STARS_WIDTH}`, 0.9),
              }),
            ),
          ],
        },
      ],
    },
    VERTICAL,
  );
}

const PICTURE = { x: 12, y: 10, side: 116 } as const;
const PLAYER_WIDTH = VERTICAL_BOXES.playerInfo.width;
/** The room right of the picture, and all of it without one. */
const BESIDE = `(var(--avatar) ? 346 : ${PLAYER_WIDTH - PICTURE.x})`;
const MOD = { width: 48, height: 34, gap: 4 } as const;
const GLOBE = 11.5;

/** The ring and dot before the global rank, its left edge at 0. */
function globe(middle: number): StyleNode[] {
  return [
    {
      type: 'ellipse',
      id: 'globe-ring',
      y: middle - GLOBE,
      width: 2 * GLOBE,
      height: 2 * GLOBE,
      stroke: { width: 4, colour: 'theme.text' },
    },
    {
      type: 'ellipse',
      id: 'globe-dot',
      x: GLOBE - 4,
      y: middle - 4,
      width: 8,
      height: 8,
      fill: 'theme.text',
    },
  ];
}

/** The mods, each the skin's icon or its acronym on a plate. */
function mods(tokens: SetTokens, shape: VerticalPlain): StyleNode {
  return {
    type: 'group',
    id: 'mods',
    visible: 'var(--showMods) and (length(play.modList) ?? 0) > 0',
    hug: true,
    height: MOD.height,
    children: [
      {
        type: 'repeat',
        id: 'mods-list',
        each: 'play.modList',
        max: STYLE_PACK_LIMITS.mods,
        x: 0,
        y: 0,
        width: 0,
        height: MOD.height,
        layout: { direction: 'row', gap: MOD.gap },
        item: {
          type: 'group',
          id: 'mod',
          width: `item.icon != null ? ${MOD.height} * item.icon.aspect : ${MOD.width}`,
          height: MOD.height,
          children: [
            {
              type: 'image',
              id: 'mod-icon',
              visible: 'item.icon != null',
              src: 'item.icon',
              width: `${MOD.height} * item.icon.aspect`,
              height: MOD.height,
              fit: 'contain',
            },
            {
              type: 'rect',
              id: 'mod-plate',
              visible: 'item.icon == null',
              width: MOD.width,
              height: MOD.height,
              radius: shape.modRadius,
              fill: platePalette(tokens).raised,
            },
            {
              ...setText(tokens, {
                id: 'mod-acronym',
                visible: 'item.icon == null',
                text: '{item.acronym}',
                x: MOD.width / 2,
                y: MOD.height / 2,
                align: 'center',
                size: 28,
                weight: 800,
                colour: platePalette(tokens).smallInk,
                maxWidth: MOD.width - 4,
                shrink: 'both',
                shadow: false,
              }),
              textEdge: 'cap',
            },
          ],
        },
      },
    ],
  };
}

/** The player: the picture, and right of it the name over the mods and the global rank. */
export function verticalPlayer(tokens: SetTokens, shape: VerticalPlain): StylePackManifest {
  const { side } = PICTURE;
  return setManifest(
    tokens,
    'playerInfo',
    {
      description:
        'A square profile picture with the name, the mods and the global rank beside it.',
      ...verticalPlace('playerInfo'),
      params: [
        { key: 'avatar', kind: 'boolean', label: 'Profile picture', default: true },
        { key: 'name', kind: 'boolean', label: 'Name', default: true },
        { key: 'ranks', kind: 'boolean', label: 'Global rank', default: true },
        SHOW_MODS_PARAM,
        { key: 'shake', kind: 'boolean', label: 'Shake on a miss', default: true },
      ],
      keyframes: {
        shake: {
          '20%': { rotate: 'var(--shake) ? -8 : 0' },
          '50%': { rotate: 'var(--shake) ? 6 : 0' },
          '80%': { rotate: 'var(--shake) ? -3 : 0' },
        },
        hurt: { '0%': { opacity: 'var(--shake) ? 1 : 0' }, '100%': { opacity: 0 } },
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
              x: PICTURE.x,
              y: PICTURE.y,
              width: side,
              height: side,
              origin: ['50%', '50%'],
              animations: [
                { keyframes: 'shake', on: 'miss', duration: '300ms', easing: 'ease-out' },
              ],
              children: [
                ...standInPicture({
                  avatar: 'player.avatar',
                  side,
                  radius: shape.pictureRadius,
                  fill: tokens.palette.standIn,
                  pictureId: 'picture',
                  initial: setText(tokens, {
                    id: 'initial',
                    text: "{initial(player.name) ?? '?'}",
                    visible: 'player.avatar == null',
                    x: side / 2,
                    y: side / 2,
                    align: 'center',
                    size: 62,
                    weight: 900,
                    colour: tokens.palette.standInInk,
                  }),
                }),
                {
                  type: 'rect',
                  id: 'hurt',
                  width: side,
                  height: side,
                  radius: shape.pictureRadius,
                  opacity: 0,
                  stroke: { width: 6, colour: 'theme.judgement.miss' },
                  animations: [
                    { keyframes: 'hurt', on: 'miss', duration: '400ms', easing: 'linear' },
                  ],
                },
              ],
            },
            onBaseline(
              setText(tokens, {
                id: 'name',
                visible: 'var(--name) and player.name != null',
                text: '{ellipsis(player.name, 18)}',
                x: PLAYER_WIDTH,
                y: PICTURE.y + 46,
                align: 'right',
                font: 'theme.display',
                size: 44,
                weight: 700,
                maxWidth: BESIDE,
                shrink: 'both',
              }),
            ),
            {
              type: 'group',
              id: 'line',
              y: PICTURE.y + 67,
              width: PLAYER_WIDTH,
              height: MOD.height,
              layout: { direction: 'row', gap: 0, align: 'end' },
              children: [
                {
                  type: 'group',
                  id: 'line-fit',
                  hug: true,
                  height: MOD.height,
                  fitWidth: BESIDE,
                  origin: ['100%', '50%'],
                  layout: { direction: 'row', gap: 18 },
                  children: [
                    mods(tokens, shape),
                    {
                      type: 'group',
                      id: 'global-rank',
                      visible: 'var(--ranks) and player.globalRank != null',
                      hug: true,
                      height: MOD.height,
                      children: [
                        ...globe(MOD.height / 2),
                        onBaseline(
                          setText(tokens, {
                            id: 'global-number',
                            text: "{'#' + thousands(player.globalRank)}",
                            x: 2 * GLOBE + 8.5,
                            y: 28,
                            size: 32,
                            weight: tokens.numberWeight,
                          }),
                        ),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    VERTICAL,
  );
}
