/**
 * The name and the ranks of the player card, and how the name and the global rank share the row
 * of the banner: each is estimated from the look's font measures and made smaller to fit, never cut.
 */

import type { StyleNode } from '../../types.ts';
import type { LookId } from '../../../theme/looks.ts';
import { FLAG_FRAMES, codeShown, flagShown, flagUnit } from '../flag-draw.ts';
import type { FlagUnit } from '../flag-draw.ts';
import { num } from './expr.ts';
import { BANNER_RIGHT } from './geometry.ts';
import { lookFigures, lookNameGlyph } from './look-faces.ts';
import { cardText, label, modChipsWidth, placed, PRINTED } from './parts/index.ts';
import type { PartContext } from './parts/index.ts';
import type { CardTokens } from './token-types.ts';

/** The left edge of the name, past the avatar. */
const NAME_X = 526;

/**
 * The row of the name and the global rank on the card with the osu! API: from the name's start to
 * the banner's right edge, less the country label that follows the name and the gap before it.
 */
const COUNTRY_LABEL = 110;
const COUNTRY_GAP = 30;
const ROW_ROOM = BANNER_RIGHT - NAME_X - COUNTRY_LABEL - COUNTRY_GAP;
const FLAG_HEIGHTS: Readonly<Record<LookId, number>> = Object.freeze({
  arc: 44,
  block: 40,
  hairline: 40,
  arcade: 40,
  riso: 40,
  visor: 38,
  facet: 42,
});
/** The least share the rank is drawn at, however long the name. */
const RANK_FLOOR = 0.6;
/** The room kept free beside a flag, px: unlike the written code it is a solid plate. */
const FLAG_CLEARANCE = 20;
/** The room of the name on the card without the API: the mods stand to the right of it. */
const OFFLINE_ROW_ROOM = BANNER_RIGHT - NAME_X - COUNTRY_GAP;
/** The row of mod chips on the card without the API; the name leaves the room the chips are estimated to take. */
export const OFFLINE_CHIPS = { size: 40, width: 600 } as const;

function cardFlag(tokens: CardTokens): FlagUnit {
  return flagUnit({
    frame: FLAG_FRAMES[tokens.id],
    height: FLAG_HEIGHTS[tokens.id],
    scale: 2,
    of: 'player',
    accent: 'var(--accent)',
    visible: flagShown('player'),
  });
}

/** The row's room beside the country as it is written: the flag takes what it really takes. */
function rowRoom(context: PartContext, tokens: CardTokens): string {
  const { width } = cardFlag(tokens);
  const beside = `${ROW_ROOM + COUNTRY_LABEL - FLAG_CLEARANCE} - (${width})`;
  return context.tests.use(`(${flagShown('player')} ? ${beside} : ${ROW_ROOM})`);
}

/**
 * What the name and the rank are estimated to take of their row, px, as expressions: a name is
 * its characters at the look's average letter, the rank is its digits and `#` at the average
 * digit of the look's numbers font (for the share) or at the widest digit (for the room the name
 * is left: no digits may overlap it) and its commas at the comma's width (one after every three
 * digits), at the rank's full size.
 */
function estimates(
  context: PartContext,
  tokens: CardTokens,
): { name: string; rank: string; widest: string } {
  const { digit, average, comma } = lookFigures(tokens);
  const length = "length(player.globalRank.text ?? '')";
  const commas = `floor(max(${length} - 1, 0) / 4)`;
  const ems = (width: number): string =>
    `(${length} * ${num(width)} - ${commas} * ${num(width - comma)}) * ${tokens.sizes.rank}`;
  return {
    name: context.tests.use(
      `length(player.name ?? '') * ${num(lookNameGlyph(tokens) * tokens.sizes.name)}`,
    ),
    rank: context.tests.use(ems(average)),
    widest: context.tests.use(ems(digit)),
  };
}

/**
 * The share the rank is drawn at, with the name: both are made smaller by the same share when
 * the estimates of the two together are wider than their row, down to the floor for the rank.
 */
function rankShare(context: PartContext, tokens: CardTokens): string {
  const { name, rank } = estimates(context, tokens);
  const room = rowRoom(context, tokens);
  return context.tests.use(`clamp(${room} / max(1, ${name} + ${rank}), ${RANK_FLOOR}, 1)`);
}

/**
 * How wide the name may be: what the rank, at the share it is drawn at and with its widest
 * digits, leaves of the row. The name is made smaller to fit, never cut, so it cannot reach the
 * rank, whatever digits the rank has or shows while it counts up.
 */
function nameRoom(context: PartContext, tokens: CardTokens): string {
  const { widest } = estimates(context, tokens);
  const room = rowRoom(context, tokens);
  return context.tests.use(`${room} - ${widest} * ${rankShare(context, tokens)}`);
}

/**
 * How much wider than its estimate the rank may come out before it is made smaller: a share of
 * the estimate and a part of the rank's size (the `#` is wider than a digit in some fonts: Block's
 * numbers font is 0.048 of the size over at one digit and 1.1 % over at seven). Measured over
 * every digit count from 1 to 9 in each look's own fonts the rank stays at least a hundredth of
 * its size under this, so the rank is made smaller only for a wider font than the look's own.
 */
export const RANK_SLACK = { share: 1.01, size: 0.06 } as const;

/** How wide the rank may be: the room the name's share was worked out leaving it, and a little more. */
function rankRoom(context: PartContext, tokens: CardTokens): string {
  const { widest } = estimates(context, tokens);
  const room = `(${widest} * ${RANK_SLACK.share} + ${num(RANK_SLACK.size * tokens.sizes.rank)})`;
  return context.tests.use(`${room} * ${rankShare(context, tokens)}`);
}

/** How wide the name of the card without the API may be: the row less the width its mod chips are estimated to take. */
function offlineNameRoom(context: PartContext): string {
  return context.tests.use(`${OFFLINE_ROW_ROOM} - ${modChipsWidth(OFFLINE_CHIPS)}`);
}

/** The name, with the country code after it, and the ranks under it. */
export function nameBlock(
  context: PartContext,
  tokens: CardTokens,
  y: number,
  online: boolean,
): StyleNode {
  const { motions } = context;
  // The two cards have names of their own: a pack's node ids are unique.
  const k = online ? '' : 'off-';
  const size = tokens.sizes.name;
  const row: StyleNode[] = [
    cardText(context, {
      id: `${k}name`,
      text: '{player.name}',
      size,
      weight: 900,
      colour: 'theme.text',
      onPicture: PRINTED.ink,
      font: 'display',
      evenFit: online ? nameRoom(context, tokens) : offlineNameRoom(context),
    }),
  ];
  if (online) {
    const code = label(context, {
      id: `${k}country`,
      value: 'player.country.text',
      size: 24,
      weight: 800,
      fill: tokens.inks.country.fill,
      ink: tokens.inks.country.ink,
    });
    const flag = cardFlag(tokens);
    // The label is 34 px high; the flag's middle is the label's.
    const labelTop = Math.round(size * 0.37);
    row.push(
      { ...code, visible: `player.country.text != null and (${codeShown('player')})`, y: labelTop },
      { ...flag.node, y: Math.round(labelTop + 17 - flag.top - FLAG_HEIGHTS[tokens.id] / 2) },
    );
  }
  const second: StyleNode[] = online
    ? [
        cardText(context, {
          id: `${k}country-rank`,
          text: '{player.countryRank.text}',
          size: 32,
          weight: 700,
          colour: 'theme.text',
          onPicture: PRINTED.ink,
        }),
        cardText(context, {
          id: `${k}country-name`,
          text: '{player.countryName.text}',
          size: 32,
          weight: 700,
          colour: 'theme.muted',
          onPicture: PRINTED.muted,
        }),
      ]
    : [
        cardText(context, {
          id: `${k}played-label`,
          visible: 'player.playedAt.text != null',
          text: 'played',
          size: 32,
          weight: 700,
          colour: 'theme.muted',
          onPicture: PRINTED.muted,
        }),
        cardText(context, {
          id: `${k}played-at`,
          text: '{player.playedAt.text}',
          size: 32,
          weight: 700,
          colour: 'theme.text',
          onPicture: PRINTED.ink,
        }),
      ];
  return placed(
    `${k}name-block`,
    { x: NAME_X, y },
    [
      {
        type: 'group',
        id: `${k}name-row`,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        layout: { direction: 'row', gap: 20 },
        children: row,
      },
      {
        type: 'group',
        id: `${k}second-row`,
        x: 0,
        y: 102,
        width: 0,
        height: 0,
        layout: { direction: 'row', gap: 12 },
        children: second,
      },
    ],
    { motion: motions.from(-40, 0, { delay: 240, duration: 520 }) },
  );
}

/** The global rank and the total pp at the right of the banner. */
export function standing(context: PartContext, tokens: CardTokens, y: number): StyleNode {
  const { motions } = context;
  return placed(
    'standing',
    { x: 0, y },
    [
      cardText(context, {
        id: 'global-rank',
        text: motions.count('player.globalRank.text', { delay: 300, duration: 1100 }),
        x: BANNER_RIGHT,
        y: 22,
        align: 'right',
        size: `${tokens.sizes.rank} * ${rankShare(context, tokens)}`,
        weight: 900,
        colour: 'theme.text',
        onPicture: PRINTED.ink,
        font: 'numbers',
        // The name was left the room of the rank's estimate; digits much wider than it says (a
        // wider font than the look was made for) make the rank smaller instead of running into
        // the name.
        evenFit: rankRoom(context, tokens),
      }),
      cardText(context, {
        id: 'total-pp',
        text: motions.count('player.pp.text', { delay: 300, duration: 1100 }),
        x: BANNER_RIGHT - 2,
        y: 138,
        align: 'right',
        size: 42,
        weight: 900,
        colour: 'theme.text',
        onPicture: PRINTED.ink,
        font: 'numbers',
      }),
    ],
    { motion: motions.from(40, 0, { delay: 240, duration: 520 }) },
  );
}
