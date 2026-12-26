import type { StyleNode } from '../types.ts';
import {
  OWN_SPEED,
  READY,
  SPEED_TEXT,
  builtinManifest,
  onChip,
  widgetText,
  withSpeed,
} from './shared.ts';
import { codeShown, countryAsParam, flagShown, flagUnit } from './flag-draw.ts';

/** The badge with the profile picture, its ring, and where the text starts. */
const AVATAR = { size: 64, ring: 3 } as const;
const TEXT_X = AVATAR.size + 12;
/** The middle of the badge, and the heights of the name and the line below it. */
const CENTRE_Y = 36;
const NAME_Y = 24;
const DETAILS_Y = 54;
/** The width of the box. */
const BOX_WIDTH = 300;
/**
 * How wide the name and the line under it may be: from where the text starts to the box's edge,
 * less a margin.
 */
const TEXT_ROOM = BOX_WIDTH - TEXT_X - 4;

/** A tag on the second line (the country code, a mod): its size and the gap after it. */
const TAG = { width: 30, height: 18, radius: 4, gap: 6 } as const;
/** Mod tags shown at most; more would run past the box. */
const MAX_MODS = 6;
const AVATAR_TEXT = '#0b1220';
const MOD_TAG = { fill: '#3a2a4a', border: '#8a5cc8', text: '#e7d6ff' } as const;
const COUNTRY_TAG = { fill: '#1e2430', border: '#cfd4de', text: '#ffffff' } as const;

/**
 * Whether the second line is laid out as one group, drawn smaller as a whole when it is wider than
 * its room: with the skin's icons, with the speed written after its mod, and when the tags and the
 * rank would run past the box.
 */
const ONE_LINE = '(play.hasModIcons or var(--long) or var(--speedShown))';

const CODE_ON = `player.country != null and (${codeShown('player')})`;
const FLAG_ON = flagShown('player');
/** The country's flag, as high as a tag; `prefix` tells the two places apart. */
const flag = (prefix: string) =>
  flagUnit({
    frame: { line: COUNTRY_TAG.border },
    height: TAG.height,
    scale: 1,
    of: 'player',
    accent: 'theme.accent',
    visible: FLAG_ON,
    prefix,
  });

/** A tag's frame and its text; `x` is where its left edge is (an expression or a number). */
function tag(
  id: string,
  x: string | number,
  text: string,
  look: { fill: string; border: string; text: string },
  extra: Partial<StyleNode> = {},
): StyleNode {
  return onChip({
    type: 'group',
    id,
    x,
    y: DETAILS_Y - TAG.height / 2,
    width: TAG.width,
    height: TAG.height,
    ...extra,
    children: [
      {
        // The fill and the rule of the old drawing share one path inset by half the rule's width;
        // a rule is drawn inside its node, so it takes a node of its own, a half pixel larger.
        type: 'rect',
        id: `${id}-fill`,
        x: 0.5,
        y: 0.5,
        width: TAG.width - 1,
        height: TAG.height - 1,
        radius: TAG.radius,
        fill: look.fill,
      },
      {
        type: 'rect',
        id: `${id}-rule`,
        width: TAG.width,
        height: TAG.height,
        radius: TAG.radius + 0.5,
        stroke: { width: 1, colour: look.border },
      },
      {
        type: 'text',
        id: `${id}-text`,
        text,
        x: TAG.width / 2,
        y: TAG.height / 2,
        align: 'center',
        valign: 'middle',
        font: 'inter',
        size: 11,
        weight: 700,
        letterSpacing: 11 * 0.04,
        colour: look.text,
      },
    ],
  });
}

/**
 * The second line as one group (`ONE_LINE`): the country, each mod as its icon (18 high, as wide as
 * the picture) or, for a mod without one, as its tag, the speed after the mod that sets it when it
 * is the play's own, then the rank.
 */
function detailsInOneLine(): StyleNode {
  return {
    type: 'group',
    id: 'details-icons',
    visible: `${READY} and player.name != null and ${ONE_LINE}`,
    x: TEXT_X,
    y: DETAILS_Y - TAG.height / 2,
    height: TAG.height,
    hug: true,
    origin: [0, '50%'],
    fitWidth: TEXT_ROOM,
    layout: { direction: 'row', gap: TAG.gap },
    children: [
      tag('country-line', 0, '{player.country}', COUNTRY_TAG, { visible: CODE_ON, y: 0 }),
      { ...flag('line-').node, y: -1 },
      {
        type: 'group',
        id: 'mod-icons-line',
        hug: true,
        height: TAG.height,
        children: withSpeed(
          {
            type: 'repeat',
            id: 'mod-icons',
            each: 'play.modList',
            max: MAX_MODS,
            layout: { direction: 'row', gap: TAG.gap },
            x: 0,
            y: 0,
            width: 0,
            height: TAG.height,
            item: {
              type: 'group',
              id: 'mod-slot',
              width: `item.icon != null ? ${TAG.height} * item.icon.aspect : ${TAG.width}`,
              height: TAG.height,
              children: [
                {
                  type: 'image',
                  id: 'mod-icon',
                  visible: 'item.icon != null',
                  src: 'item.icon',
                  width: `${TAG.height} * item.icon.aspect`,
                  height: TAG.height,
                  fit: 'contain',
                },
                tag('mod-line', 0, '{item.acronym}', MOD_TAG, {
                  visible: 'item.icon == null',
                  y: 0,
                }),
              ],
            },
          },
          {
            shown: 'var(--speedShown)',
            gap: TAG.gap,
            height: TAG.height,
            speed: widgetText({
              id: 'mod-speed',
              text: SPEED_TEXT,
              x: 0,
              y: TAG.height / 2,
              size: 15,
              weight: 600,
              colour: MOD_TAG.text,
            }),
          },
        ),
      },
      widgetText({
        id: 'rank-line',
        text: "{'#' + thousands(player.globalRank)}",
        x: 0,
        y: TAG.height / 2,
        size: 15,
        weight: 500,
        colour: '#cfd4de',
      }),
    ],
  };
}

/**
 * A round badge with the player's profile picture (their initial while there is none), the
 * player's name, and below it their country (as its code), the play's mods and their global rank.
 * Without the osu! API only the initial, the name and the mods show.
 */
export const PLAYER_INFO_CLASSIC = builtinManifest({
  styleId: 'playerInfo.classic',
  type: 'playerInfo',
  name: 'Classic',
  description: 'The player with a round profile picture, their name, country, mods and rank.',
  box: { width: BOX_WIDTH, height: 72 },
  place: { x: 24, y: 126 },
  params: [countryAsParam('flag')],
  vars: {
    // Tags are laid left to right after the text starts: the country (when known), then the mods,
    // then the rank.
    lead: 'player.country != null ? 1 : 0',
    speedShown: OWN_SPEED,
    mods: `min(length(play.modList) ?? 0, ${MAX_MODS})`,
    // The room the country takes before the mods, its gap included.
    countryRoom: `var(--lead) * ((${FLAG_ON} ? ${flag('').width} : ${TAG.width}) + ${TAG.gap})`,
    // The widest letter of the rank is 9.8 px wide.
    long: `var(--countryRoom) + ${TAG.width + TAG.gap} * var(--mods) + 9.8 * length('#' + thousands(player.globalRank ?? 0)) > ${TEXT_ROOM}`,
  },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: `${READY} and player.name != null`,
      width: 'box.width',
      height: 'box.height',
      children: [
        {
          type: 'ellipse',
          id: 'badge',
          y: CENTRE_Y - AVATAR.size / 2,
          width: AVATAR.size,
          height: AVATAR.size,
          fill: 'theme.accent',
        },
        {
          type: 'image',
          id: 'picture',
          y: CENTRE_Y - AVATAR.size / 2,
          width: AVATAR.size,
          height: AVATAR.size,
          src: 'player.avatar',
          fit: 'cover',
          radius: AVATAR.size / 2,
        },
        {
          // A ring is drawn inside its node: the node is the badge's, the ring on its edge.
          type: 'ellipse',
          id: 'ring',
          y: CENTRE_Y - AVATAR.size / 2,
          width: AVATAR.size,
          height: AVATAR.size,
          stroke: { width: AVATAR.ring, colour: 'alpha(#ffffff, 0.85)' },
        },
        {
          type: 'text',
          onChip: true,
          id: 'initial',
          visible: 'player.avatar == null',
          text: "{initial(player.name) ?? '?'}",
          x: AVATAR.size / 2,
          y: CENTRE_Y,
          align: 'center',
          valign: 'middle',
          font: 'inter',
          size: 24,
          weight: 800,
          colour: AVATAR_TEXT,
        },
        {
          ...widgetText({
            id: 'name',
            text: '{player.name}',
            x: TEXT_X,
            y: NAME_Y,
            size: 24,
            weight: 700,
          }),
          // A name is never cut: one wider than its room is made smaller, evenly, to end inside
          // the box.
          maxWidth: TEXT_ROOM,
          shrink: 'both',
        },
        tag('country', TEXT_X, '{player.country}', COUNTRY_TAG, {
          visible: `${CODE_ON} and not ${ONE_LINE}`,
        }),
        {
          ...flag('').node,
          x: TEXT_X,
          y: DETAILS_Y - flag('').height / 2,
          visible: `${FLAG_ON} and not ${ONE_LINE}`,
        },
        detailsInOneLine(),
        {
          type: 'repeat',
          id: 'mods',
          visible: `not ${ONE_LINE}`,
          each: 'play.modList',
          max: MAX_MODS,
          item: tag(
            'mod',
            `${TEXT_X} + var(--countryRoom) + ${TAG.width + TAG.gap} * index`,
            '{item.acronym}',
            MOD_TAG,
          ),
        },
        {
          ...widgetText({
            id: 'rank',
            text: "{'#' + thousands(player.globalRank)}",
            x: TEXT_X,
            y: DETAILS_Y,
            size: 15,
            weight: 500,
            colour: '#cfd4de',
          }),
          x: `${TEXT_X} + var(--countryRoom) + ${TAG.width + TAG.gap} * var(--mods)`,
          visible: `not ${ONE_LINE}`,
        },
      ],
    },
  ],
});
