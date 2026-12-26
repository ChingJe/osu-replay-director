/**
 * The player card: the player on a banner over a panel. With the osu! API the banner is the
 * player's cover (or the beatmap's picture), the panel holds the badges, the plays per month and
 * a row of facts; without it (and for Auto, and for a player the website does not have) the card
 * is a deliberate title bar: the beatmap's picture, the player's name and, in a slim panel, what
 * is being played. Which of the two is drawn follows `scene.online`, which is true when the
 * website gave the player.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, anyOf, cornerRadius, present } from './expr.ts';
import { BANNER_RIGHT, CARD_WIDTH as WIDTH, CARD_X as X0, PANEL_RIGHT } from './geometry.ts';
import {
  avatar,
  banner,
  baselineAt,
  cardText,
  facts,
  modChips,
  panel,
  panelShadow,
  placed,
  playCountChart,
  playerBannerFrame,
  PRINTED,
} from './parts/index.ts';
import type { PanelRow, PanelSpec, PaperFrame, PartContext } from './parts/index.ts';
import { ACCENT_PARAM, showModsParam } from '../shared.ts';
import { countryAsParam } from '../flag-draw.ts';
import { nameBlock, OFFLINE_CHIPS, standing } from './player-name.ts';
import type { CardTokens } from './token-types.ts';

const AVATAR = 164;

const COVER = 'var(--cover) ? (player.cover ?? beatmap.background) : beatmap.background';
const HAS_BADGES = "var(--badges) and (player.badges.text ?? '0') != '0'";
const HAS_PLAYS = 'var(--playCount) and length(player.monthlyPlays) >= 2';
/** The facts of the row under the chart: the scene field of each, the id of its node and its label. */
const PLAYER_FACTS = [
  { id: 'accuracy', field: 'accuracy', name: 'accuracy' },
  { id: 'plays', field: 'playCount', name: 'plays' },
  { id: 'played', field: 'playTime', name: 'played' },
  { id: 'level', field: 'level', name: 'level' },
] as const;
const FACT_TESTS = PLAYER_FACTS.map(({ field }) => `player.${field}.text != null`);
const HAS_FACTS = `var(--facts) and ${anyOf(FACT_TESTS)}`;

/** The badges row: the count, the pictures of the first six, and what the chart is of. */
function badgesRow(context: PartContext): PanelRow {
  const { motions } = context;
  const fade = { opacity: motions.progress({ delay: 520, duration: 520 }) };
  const peak = "indexOf(player.monthlyPlays, 'peak')";
  const badges = placed(
    'badges',
    { x: 0, y: 0 },
    [
      cardText(context, {
        id: 'badge-count',
        text: '{player.badges.text}',
        x: 30,
        y: 0,
        size: 44,
        weight: 900,
        colour: ACCENT,
        font: 'numbers',
      }),
      cardText(context, {
        id: 'badge-label',
        text: "{match(player.badges.text ?? '', '1', 'badge', 'badges')}",
        x: 30,
        y: 52,
        size: 20,
        weight: 700,
        colour: 'theme.muted',
        flat: true,
        caption: true,
        fitsSpacing: true,
      }),
      {
        type: 'repeat',
        id: 'badge-pictures',
        each: 'player.badgeImages',
        max: 6,
        x: 150,
        y: 8,
        width: 6 * 120 + 5 * 12,
        height: 56,
        layout: { direction: 'row', gap: 12 },
        item: {
          type: 'group',
          id: 'badge',
          width: 120,
          height: 56,
          ...motions.from(0, 14, { delay: 640, duration: 320, step: 80, items: 6 }),
          children: [
            {
              type: 'image',
              id: 'badge-picture',
              src: 'item.image',
              fit: 'cover',
              width: 120,
              height: 56,
              radius: cornerRadius(context.tokens, 6),
            },
          ],
        },
      },
    ],
    { visible: context.tests.use(HAS_BADGES) },
  );
  const header = placed(
    'chart-header',
    { x: 0, y: 0 },
    [
      cardText(context, {
        id: 'chart-title',
        text: 'Play count over time',
        x: PANEL_RIGHT - X0,
        y: 4,
        align: 'right',
        size: 22,
        weight: 700,
        colour: 'theme.muted',
        ...(context.tokens.captions ? { caption: true } : { italic: true }),
        flat: true,
      }),
      {
        type: 'repeat',
        id: 'chart-peak',
        each: `slice(player.monthlyPlays, ${peak}, ${peak} + 1)`,
        max: 1,
        item: cardText(context, {
          id: 'chart-peak-text',
          text: 'peak {thousands(item.count)} · {item.month}',
          x: PANEL_RIGHT - X0,
          y: 36,
          align: 'right',
          size: 22,
          weight: 700,
          colour: 'theme.text',
          flat: true,
          extra: { opacity: motions.progress({ delay: 2020, duration: 300 }) },
        }),
      },
    ],
    { visible: context.tests.use(HAS_PLAYS) },
  );
  return {
    // 14 px of space under the badges, so that the panel's rows need no gap between them.
    height: 94,
    visible: anyOf([HAS_BADGES, HAS_PLAYS]),
    node: placed('badges-row', { x: 0, y: 0, width: WIDTH, height: 94 }, [badges, header], {
      motion: fade,
    }),
  };
}

/** The chart of the plays per month. */
function chartRow(context: PartContext): PanelRow {
  const { motions } = context;
  return {
    height: 234,
    visible: HAS_PLAYS,
    node: placed(
      'chart-row',
      { x: 0, y: 0, width: WIDTH, height: 234 },
      [
        placed(
          'chart',
          { x: 82, y: 0 },
          playCountChart(context, {
            id: 'plays',
            width: 1208,
            height: 196,
            reveal: { delay: 820, duration: 1200 },
            peak: { delay: 2020, duration: 300 },
          }),
        ),
      ],
      { motion: { opacity: motions.progress({ delay: 520, duration: 520 }) } },
    ),
  };
}

/** The row of facts under a line. */
function factsRow(context: PartContext): PanelRow {
  const { motions } = context;
  const piece = (text: string, name: string) => [
    { text: `{${text}}`, size: 30, weight: 900, colour: 'theme.text', font: 'numbers' as const },
    { text: name, size: 22, weight: 700, colour: 'theme.muted' },
  ];
  return {
    height: 48,
    visible: HAS_FACTS,
    node: placed('facts-row', { x: 0, y: 0, width: WIDTH, height: 48 }, [
      {
        type: 'rect',
        id: 'facts-line',
        x: 30,
        y: 0,
        width: WIDTH - 60,
        height: 1,
        fill: context.tokens.rule,
        opacity: motions.progress({ delay: 1100, duration: 600 }),
      },
      placed('facts-at', { x: 30, y: 12 }, [
        facts(context, {
          id: 'facts',
          width: WIDTH - 60,
          size: 30,
          fitsSpacing: true,
          fitsWidth: true,
          enter: { delay: 1100, duration: 300, step: 90 },
          facts: PLAYER_FACTS.map(({ id, field, name }) => ({
            id,
            visible: `player.${field}.text != null`,
            pieces: piece(`player.${field}.text`, name),
          })),
        }),
      ]),
    ]),
  };
}

/** The frame of paper round the player's picture, for a look on paper. */
function avatarFrame(tokens: CardTokens): PaperFrame {
  const { paper } = tokens;
  return paper.kind === 'none'
    ? paper
    : { kind: 'paper', ...paper.player.avatar, ink: paper.secondInk };
}

/** Where the panel under a banner ending at `bottom` starts: below it, by the look's gap. */
function panelTop(tokens: CardTokens, bottom: number): number {
  return bottom + tokens.panel.gap;
}

/** The second ink's copy of the panel, for a look on paper; drawn before the panel. */
function panelShadowOf(context: PartContext, spec: PanelSpec): StyleNode[] {
  const { paper } = context.tokens;
  return paper.kind === 'none'
    ? []
    : [panelShadow(context, spec, { ...paper.player.panelShadow, ink: paper.secondInk })];
}

/** The card with the osu! API: the player's cover, and the badges, plays and facts under it. */
function onlineNodes(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions } = context;
  const y = 228;
  const height = 212;
  const frame = playerBannerFrame(context, 'banner-frame', { x: X0, y, width: WIDTH, height });
  const head = [
    ...(frame === null ? [] : [frame]),
    banner(context, {
      id: 'banner',
      x: X0,
      y,
      width: WIDTH,
      height,
      image: COVER,
      wipe: { delay: 0, duration: 560 },
    }),
    placed(
      'avatar',
      { x: 328, y: y + 24, width: AVATAR, height: AVATAR },
      avatar(context, 'avatar', AVATAR, avatarFrame(tokens)),
      {
        motion: motions.from(-24, 0, { delay: 160, duration: 480 }),
      },
    ),
    nameBlock(context, tokens, y + 34, true),
    standing(context, tokens, y),
  ];
  const panelSpec: PanelSpec = {
    id: 'panel',
    x: X0,
    y: panelTop(tokens, y + height),
    width: WIDTH,
    padding: { top: 22, bottom: 14 },
    gap: 0,
    rows: [badgesRow(context), chartRow(context), factsRow(context)],
    unfold: { delay: 520, duration: 520 },
  };
  return placed(
    'online',
    { x: 0, y: 0, width: 1920, height: 1080 },
    [...head, ...panelShadowOf(context, panelSpec), panel(context, panelSpec)],
    { visible: 'scene.online' },
  );
}

/** The row of the slim panel: what is being played, its title, version and artist on one baseline. */
function nowPlayingRow(context: PartContext): StyleNode {
  const { motions } = context;
  // The caption and the beatmap's names stand on one baseline, however each is shrunk.
  const nowPlaying = baselineAt(context, 32, 700);
  return placed(
    'now-playing-row',
    { x: 0, y: 0, width: WIDTH, height: 78 },
    [
      {
        // The caption and the beatmap's names in one row, so that the names start
        // after the caption's own width, whatever the font makes it.
        type: 'group',
        id: 'now-playing-title',
        x: 30,
        y: 20,
        width: 0,
        height: 0,
        layout: { direction: 'row', gap: 14 },
        children: [
          cardText(context, {
            id: 'now-playing',
            text: 'now playing',
            y: nowPlaying,
            valign: 'baseline',
            size: 22,
            weight: 700,
            colour: 'theme.muted',
            flat: true,
            caption: true,
            fitsSpacing: true,
          }),
          cardText(context, {
            id: 'np-title',
            visible: present('beatmap.title.text'),
            text: '{beatmap.title.text}',
            y: nowPlaying,
            valign: 'baseline',
            size: 32,
            weight: 700,
            colour: 'theme.text',
            cut: 560,
          }),
          cardText(context, {
            id: 'np-version',
            visible: present('beatmap.version.text'),
            text: '[{beatmap.version.text}]',
            y: nowPlaying,
            valign: 'baseline',
            size: 32,
            weight: 700,
            colour: context.tokens.inks.version,
            cut: 220,
          }),
          cardText(context, {
            id: 'np-artist',
            visible: present('beatmap.artist.text'),
            text: '{beatmap.artist.text}',
            y: nowPlaying,
            valign: 'baseline',
            size: 32,
            weight: 700,
            colour: 'theme.muted',
            cut: 240,
          }),
        ],
      },
    ],
    { motion: motions.from(0, -10, { delay: 520, duration: 520 }) },
  );
}

/** The card without the API: a title bar, and what is being played in a slim panel. */
function offlineNodes(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions } = context;
  const y = 380;
  const height = 236;
  const frame = playerBannerFrame(context, 'banner-offline-frame', {
    x: X0,
    y,
    width: WIDTH,
    height,
  });
  const panelSpec: PanelSpec = {
    id: 'panel-offline',
    x: X0,
    y: panelTop(tokens, y + height),
    width: WIDTH,
    padding: { top: 0, bottom: 0 },
    gap: 0,
    rows: [
      {
        height: 78,
        visible: null,
        node: nowPlayingRow(context),
      },
    ],
    unfold: { delay: 520, duration: 520 },
  };
  return placed(
    'offline',
    { x: 0, y: 0, width: 1920, height: 1080 },
    [
      ...(frame === null ? [] : [frame]),
      banner(context, {
        id: 'banner-offline',
        x: X0,
        y,
        width: WIDTH,
        height,
        image: 'beatmap.background',
        wipe: { delay: 0, duration: 560 },
      }),
      placed(
        'avatar-offline',
        { x: 328, y: y + (height - AVATAR) / 2, width: AVATAR, height: AVATAR },
        avatar(context, 'avatar-offline', AVATAR, avatarFrame(tokens)),
        { motion: motions.from(-24, 0, { delay: 160, duration: 480 }) },
      ),
      nameBlock(context, tokens, y + 44, false),
      placed(
        'play-info',
        { x: 0, y },
        [
          {
            type: 'group',
            id: 'mods-offline',
            visible: 'var(--showMods)',
            x: BANNER_RIGHT - 600,
            y: 52,
            width: 600,
            height: 56,
            children: modChips(context, {
              id: 'mods',
              ...OFFLINE_CHIPS,
              align: 'end',
              fitsWidth: true,
            }),
          },
          cardText(context, {
            id: 'client',
            // Auto is not a play of an osu! client.
            text: "{play.auto ? 'Auto' : match(client, 'stable', 'osu!stable', 'lazer', 'osu!lazer', client)}",
            x: BANNER_RIGHT,
            y: 136,
            align: 'right',
            size: 30,
            weight: 700,
            colour: 'theme.muted',
            onPicture: PRINTED.muted,
          }),
        ],
        { motion: motions.from(40, 0, { delay: 240, duration: 520 }) },
      ),
      ...panelShadowOf(context, panelSpec),
      panel(context, panelSpec),
    ],
    { visible: 'not scene.online' },
  );
}

/** The player card in the look of `tokens`. */
export function playerCard(tokens: CardTokens): StylePackManifest {
  return cardPack({
    tokens,
    type: 'playerCard',
    kind: 'playerCard',
    description:
      'The player on a banner over badges, plays per month and facts; a title bar without the osu! API.',
    params: [
      ACCENT_PARAM,
      showModsParam('The mods of the play, on the card without website data. NM when it has none.'),
      countryAsParam(tokens.id === 'hairline' ? 'code' : 'flag'),
      {
        key: 'cover',
        kind: 'boolean',
        label: 'Cover',
        default: true,
        help: "The player's profile cover on the banner; off: the beatmap's picture.",
      },
      {
        key: 'badges',
        kind: 'boolean',
        label: 'Badges',
        default: true,
        help: "The player's badges (osu! API).",
      },
      {
        key: 'playCount',
        kind: 'boolean',
        label: 'Play count',
        default: true,
        help: 'Plays per month (osu! API).',
      },
      {
        key: 'facts',
        kind: 'boolean',
        label: 'Facts',
        default: true,
        help: 'Accuracy, plays, time played and level (osu! API).',
      },
    ],
    natural: 4500,
    centred: true,
    nodes: (context) => [onlineNodes(context, tokens), offlineNodes(context, tokens)],
  });
}
