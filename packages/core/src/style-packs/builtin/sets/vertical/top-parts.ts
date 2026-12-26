import { STYLE_PACK_LIMITS } from '../../../../styles/style-pack-limits.ts';
import type { StyleNode } from '../../../types.ts';
import {
  SETS_SPEED,
  SPEED_TEXT,
  oneLine,
  standInPicture,
  starPoints,
  onChip,
} from '../../shared.ts';
import { displayFace, inkText, platePalette, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import { DIGIT_ADVANCE, PUNCTUATION_ADVANCE } from './font-advances.ts';
import { onBaseline } from './geometry.ts';

export const STARS_SHOWN = 'var(--stars) and beatmap.stars.text != null';
export const MODS_SHOWN = 'var(--showMods) and (length(play.modList) ?? 0) > 0';
export const DIFFICULTY_SHOWN = "var(--difficulty) and (beatmap.version ?? '') != ''";

/**
 * The room of a star rating (digits and a point) of `size` px: `share` of the size for each
 * character in the look's own font, and in a chosen font that is wider, what that font needs.
 */
export function starsRoom(tokens: SetTokens, size: number, share: number): string {
  const characters = `length(beatmap.stars.text ?? '')`;
  const usual = `${characters} * ${size * share}`;
  const needed = `((${characters} - 1) * ${DIGIT_ADVANCE} + ${PUNCTUATION_ADVANCE}) * ${size}`;
  return `(theme.numbersFont == '${tokens.theme.fonts.numbers}' ? ${usual} : max(${usual}, ${needed}))`;
}

export function songStar(x: number | string, y: number, radius: number, fill: string): StyleNode {
  return { type: 'polygon', id: 'star', x, y, points: starPoints(radius), fill };
}

export function songStars(
  tokens: SetTokens,
  at: {
    readonly x: number;
    readonly y: number;
    readonly size: number;
    readonly colour?: string;
    readonly room?: number;
  },
): StyleNode {
  return onBaseline(
    setText(tokens, {
      id: 'stars',
      text: '{beatmap.stars.text}',
      x: at.x,
      y: at.y,
      size: at.size,
      weight: tokens.numberWeight,
      ...(at.colour === undefined ? {} : { colour: at.colour, shadow: false }),
      ...(at.room === undefined ? {} : { maxWidth: at.room, shrink: 'both' }),
    }),
  );
}

export function songTitle(
  tokens: SetTokens,
  at: {
    readonly x?: number | string;
    readonly y: number;
    readonly align?: 'center' | 'right';
    readonly size: number;
    readonly weight: number;
    readonly room: number | string;
    readonly floor: number;
  },
): StyleNode {
  return onBaseline(
    setText(tokens, {
      id: 'title',
      text: "{beatmap.title ?? ''}",
      ...(at.x === undefined ? {} : { x: at.x }),
      y: at.y,
      ...(at.align === undefined ? {} : { align: at.align }),
      font: 'theme.display',
      ...displayFace(tokens),
      size: at.size,
      weight: at.weight,
      ...oneLine(at.room, at.floor),
    }),
  );
}

export function songDifficulty(
  tokens: SetTokens,
  at: {
    readonly x: number | string;
    readonly y: number;
    readonly align?: 'center' | 'right';
    readonly size: number;
    readonly weight: number;
    readonly colour: string;
    readonly room: number | string;
    readonly floor: number;
    /** The name alone, for a look that sets it apart without brackets. */
    readonly bare?: true;
  },
): StyleNode {
  return onBaseline(
    setText(tokens, {
      id: 'difficulty',
      visible: DIFFICULTY_SHOWN,
      text: at.bare === true ? '{beatmap.version}' : '[{beatmap.version}]',
      x: at.x,
      y: at.y,
      ...(at.align === undefined ? {} : { align: at.align }),
      font: 'theme.body',
      size: at.size,
      weight: at.weight,
      colour: at.colour,
      ...oneLine(at.room, at.floor),
    }),
  );
}

export function playerName(
  tokens: SetTokens,
  at: {
    readonly x: number | string;
    readonly y: number;
    readonly align?: 'center' | 'right';
    readonly size: number;
    readonly weight: number;
    readonly room: number | string;
  },
): StyleNode {
  return onBaseline(
    setText(tokens, {
      id: 'name',
      visible: 'var(--name) and player.name != null',
      text: '{ellipsis(player.name, 18)}',
      x: at.x,
      y: at.y,
      ...(at.align === undefined ? {} : { align: at.align }),
      font: 'theme.display',
      ...displayFace(tokens),
      size: at.size,
      weight: at.weight,
      maxWidth: at.room,
      shrink: 'both',
    }),
  );
}

export function playerPicture(
  tokens: SetTokens,
  spec: {
    readonly x: number;
    readonly y: number;
    readonly side: number;
    readonly radius: number;
    readonly initial: { readonly size: number; readonly weight: number };
    readonly edge: number;
    /** The colours under and of the initial; those of the set where left out. */
    readonly standIn?: { readonly fill: string; readonly ink: string };
    /** What is drawn under and over the picture and moves with it. */
    readonly under?: readonly StyleNode[];
    readonly over?: readonly StyleNode[];
    readonly scale?: string;
  },
): StyleNode {
  const { x, y, side, radius } = spec;
  return {
    type: 'group',
    id: 'avatar',
    visible: 'var(--avatar)',
    x,
    y,
    width: side,
    height: side,
    origin: ['50%', '50%'],
    ...(spec.scale === undefined ? {} : { scale: spec.scale }),
    animations: [{ keyframes: 'shake', on: 'miss', duration: '300ms', easing: 'ease-out' }],
    children: [
      ...(spec.under ?? []),
      ...standInPicture({
        avatar: 'player.avatar',
        side,
        radius,
        fill: spec.standIn?.fill ?? tokens.palette.standIn,
        pictureId: 'picture',
        initial: setText(tokens, {
          id: 'initial',
          text: "{initial(player.name) ?? '?'}",
          visible: 'player.avatar == null',
          x: side / 2,
          y: side / 2,
          align: 'center',
          size: spec.initial.size,
          weight: spec.initial.weight,
          colour: spec.standIn?.ink ?? tokens.palette.standInInk,
        }),
      }),
      ...(spec.over ?? []),
      {
        type: 'rect',
        id: 'hurt',
        width: side,
        height: side,
        radius,
        opacity: 0,
        stroke: { width: spec.edge, colour: 'theme.judgement.miss' },
        animations: [{ keyframes: 'hurt', on: 'miss', duration: '400ms', easing: 'linear' }],
      },
    ],
  };
}

export function playerMods(
  tokens: SetTokens,
  spec: {
    readonly width: number;
    readonly height: number;
    readonly gap: number;
    readonly size: number;
    readonly weight: number;
    readonly ink?: string;
    /** Between the letters of an acronym, `em`. */
    readonly spacing?: string;
    /** How much wider than `width` the plate is, for plates that lean over the next one. */
    readonly overhang?: number;
    /** What is under the acronym of a mod without an icon; the ids and when it shows are given here. */
    readonly plate: StyleNode;
    /** Whether the plates are filled, in a colour of their own: not lines, nor the surface's. */
    readonly filled?: boolean;
    /** The speed written `lead` px after the mod that sets it, `width` px wide. */
    readonly speed: { readonly lead: number; readonly width: number; readonly plate?: StyleNode };
  },
): StyleNode {
  const { width, height, gap, overhang = 0, speed } = spec;
  const mark = `(item.icon != null ? ${height} * item.icon.aspect : ${width})`;
  // An icon does not lock into a leaning plate: the cell of a speed holds all of its plate.
  const clear = overhang === 0 ? '' : ` + (play.hasModIcons ? ${overhang} : 0)`;
  const written = (node: StyleNode, on: boolean): StyleNode =>
    on && spec.filled === true ? onChip(node) : node;
  return {
    type: 'group',
    id: 'mods',
    visible: MODS_SHOWN,
    hug: true,
    height,
    children: [
      {
        type: 'repeat',
        id: 'mods-list',
        each: 'play.modList',
        max: STYLE_PACK_LIMITS.mods,
        x: 0,
        y: 0,
        width: 0,
        height,
        layout: { direction: 'row', gap },
        item: {
          type: 'group',
          id: 'mod',
          width: `${mark} + (${SETS_SPEED} ? ${speed.lead + speed.width}${clear} : 0)`,
          height,
          children: [
            {
              type: 'image',
              id: 'mod-icon',
              visible: 'item.icon != null',
              src: 'item.icon',
              width: `${height} * item.icon.aspect`,
              height,
              fit: 'contain',
            },
            { ...spec.plate, id: 'mod-plate', visible: 'item.icon == null' },
            {
              ...written(
                setText(tokens, {
                  id: 'mod-acronym',
                  visible: 'item.icon == null',
                  text: '{item.acronym}',
                  x: (width + overhang) / 2,
                  y: height / 2,
                  align: 'center',
                  size: spec.size,
                  weight: spec.weight,
                  colour: spec.ink ?? platePalette(tokens).smallInk,
                  maxWidth: width - 4,
                  shrink: 'both',
                  shadow: false,
                  ...(spec.spacing === undefined ? {} : { letterSpacing: spec.spacing }),
                }),
                true,
              ),
              textEdge: 'cap',
            },
            {
              type: 'group',
              id: 'mod-speed',
              visible: SETS_SPEED,
              x: `${mark} + ${speed.lead}`,
              children: [
                ...(speed.plate === undefined ? [] : [speed.plate]),
                {
                  ...written(
                    setText(tokens, {
                      id: 'mod-speed-text',
                      text: SPEED_TEXT,
                      x: (speed.width + overhang) / 2,
                      y: height / 2,
                      align: 'center',
                      size: spec.size,
                      weight: spec.weight,
                      colour: spec.ink ?? inkText(tokens),
                      maxWidth: speed.width,
                      shrink: 'both',
                    }),
                    speed.plate !== undefined,
                  ),
                  textEdge: 'cap',
                },
              ],
            },
          ],
        },
      },
    ],
  };
}

export const RANK_LENGTH = 'length(var(--rankText))';

export function globalRank(
  tokens: SetTokens,
  spec: {
    readonly height: number;
    readonly y: number;
    readonly size: number;
    readonly ink?: string;
    readonly globe: { readonly radius: number; readonly line: number; readonly gap: number };
    readonly edge?: { readonly width: number; readonly colour: string };
    /** Left of the globe, for an edge that is put under it elsewhere; the edge's width by default. */
    readonly room?: number;
  },
): StyleNode {
  const { height, globe } = spec;
  const ink = spec.ink ?? 'theme.text';
  const middle = height / 2;
  const { edge, room = edge?.width } = spec;
  return {
    type: 'group',
    id: 'global-rank',
    visible: 'var(--ranks) and player.globalRank != null',
    hug: true,
    ...(room === undefined ? {} : { padding: [0, 0, 0, room] }),
    height,
    children: [
      ...(edge === undefined
        ? []
        : [
            {
              type: 'ellipse',
              id: 'globe-edge',
              x: -edge.width,
              y: middle - globe.radius - edge.width,
              width: 2 * (globe.radius + edge.width),
              height: 2 * (globe.radius + edge.width),
              fill: edge.colour,
              outlineEdge: { auto: true, ink },
            } as const,
          ]),
      {
        type: 'ellipse',
        id: 'globe-ring',
        y: middle - globe.radius,
        width: 2 * globe.radius,
        height: 2 * globe.radius,
        stroke: { width: globe.line, colour: ink },
      },
      {
        type: 'ellipse',
        id: 'globe-dot',
        x: globe.radius - globe.line,
        y: middle - globe.line,
        width: 2 * globe.line,
        height: 2 * globe.line,
        fill: ink,
      },
      onBaseline(
        setText(tokens, {
          id: 'global-number',
          text: '{var(--rankText)}',
          x: 2 * globe.radius + globe.gap,
          y: spec.y,
          size: spec.size,
          weight: tokens.numberWeight,
          ...(spec.ink === undefined ? {} : { colour: spec.ink, shadow: false }),
        }),
      ),
    ],
  };
}
