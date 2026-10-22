/**
 * The built-in scene templates: the player card, the beatmap card and the results of the scenes
 * demo, and the two failure cards of the failed-replay demo (a FAILED card for `classic`, a
 * partial result beside a FAILED stamp for `freeze`).
 *
 * Every rectangle is in the pixels of a 1920x1080 frame. A template describes the scene with all
 * its data present; elements whose data is missing are left out when it is drawn, and a panel
 * then shrinks to what is left of its content (see the scene renderer), so that a card without
 * the osu! API is smaller rather than half empty.
 *
 * Delays follow the demos: the card first, then its parts with short staggered delays, all
 * within `idealMs` so that a scene of the ideal length shows everything for a while.
 */

import type { FailureStyle, SceneKind } from '../export/program.ts';
import type {
  SceneElement,
  SceneElementType,
  SceneField,
  SceneMotion,
  SceneRect,
  SceneRequirement,
  SceneTemplate,
  SceneTextStyle,
} from './scene-data.ts';

type Align = 'center' | 'left';

/** How long an element takes to appear, unless it says otherwise. */
const APPEAR_MS = 480;

const CARD_IN_MS = 500;
const CARD_OUT_MS = 400;

/** The intro cards' background: the beatmap's, blurred and dimmed (a dark blue without one). */
const CARD_BACKGROUND: SceneTemplate['background'] = {
  kind: 'beatmap',
  blur: 28,
  dim: 0.7,
  colour: '#0c1220',
};

const BODY: SceneTextStyle = {
  size: 22,
  weight: 400,
  colour: 'muted',
  align: 'left',
  font: 'body',
};

function style(overrides: Partial<SceneTextStyle>): SceneTextStyle {
  return { ...BODY, ...overrides };
}

function motion(
  effect: SceneMotion['effect'],
  delayMs: number,
  extra: Partial<SceneMotion> = {},
): SceneMotion {
  return { delayMs, durationMs: APPEAR_MS, effect, ...extra };
}

interface ElementOptions {
  text?: string;
  fields?: { label: string; field: SceneField }[];
  style?: Partial<SceneTextStyle>;
  enter: SceneMotion;
  requires?: SceneRequirement[];
}

function element(
  id: string,
  type: SceneElementType,
  rect: SceneRect,
  options: ElementOptions,
): SceneElement {
  const result: SceneElement = {
    id,
    type,
    rect,
    style: style(options.style ?? {}),
    enter: options.enter,
    requires: options.requires ?? [],
  };
  if (options.text !== undefined) result.text = options.text;
  if (options.fields !== undefined) result.fields = options.fields;
  return result;
}

function rect(x: number, y: number, width: number, height: number): SceneRect {
  return { x, y, width, height };
}

// ---------------------------------------------------------------------------
// Player card
// ---------------------------------------------------------------------------

/**
 * The player card: avatar, name and when the play was set on the left; with the API also the
 * country, level and badges, and on the right the global rank, total pp, four statistics and the
 * plays per month.
 */
function playerCard(align: Align): SceneTemplate {
  const left = align === 'left';
  const card = left ? rect(110, 200, 1240, 680) : rect(210, 200, 1500, 680);
  const column = { x: card.x + 60, width: left ? 360 : 420 };
  const textAlign = left ? 'left' : 'center';
  const right = { x: column.x + column.width + (left ? 48 : 60) };
  const rightWidth = card.x + card.width - 60 - right.x;
  const half = (rightWidth - 30) / 2;
  const avatarX = left ? column.x : column.x + (column.width - 220) / 2;
  const online: SceneRequirement[] = ['online'];
  return {
    id: left ? 'player-card-left' : 'player-card',
    kind: 'playerCard',
    name: 'Player card',
    background: CARD_BACKGROUND,
    inMs: CARD_IN_MS,
    outMs: CARD_OUT_MS,
    idealMs: 4200,
    elements: [
      element('card', 'panel', card, { enter: motion('scale', 0) }),
      element('avatar', 'avatar', rect(avatarX, 250, 220, 220), { enter: motion('scale', 150) }),
      element('name', 'text', rect(column.x, 488, column.width, 80), {
        text: '{player.name}',
        style: { size: 66, weight: 700, colour: 'text', align: textAlign, font: 'display' },
        enter: motion('rise', 250),
      }),
      element('played', 'text', rect(column.x, 574, column.width, 32), {
        text: 'Played {player.playedAt}',
        style: { size: 24, align: textAlign },
        enter: motion('rise', 330),
      }),
      element('country', 'country', rect(column.x, 620, column.width, 40), {
        style: { size: 18, weight: 800, colour: 'text', align: textAlign },
        enter: motion('rise', 360),
        requires: online,
      }),
      element('level', 'text', rect(column.x, 676, column.width, 30), {
        text: 'Level {player.level}',
        style: { align: textAlign },
        enter: motion('rise', 400),
        requires: online,
      }),
      element('badges', 'text', rect(column.x, 714, column.width, 30), {
        text: '{player.badges} badges',
        style: { align: textAlign },
        enter: motion('rise', 460),
        requires: online,
      }),
      element('global-rank', 'text', rect(right.x, 250, half, 100), {
        text: '{player.globalRank}',
        style: { size: 92, weight: 700, colour: 'text', font: 'display' },
        enter: motion('rise', 350, { countUp: true, durationMs: 800 }),
        requires: online,
      }),
      element('global-rank-label', 'text', rect(right.x, 352, half, 30), {
        text: 'Global rank',
        enter: motion('rise', 350),
        requires: online,
      }),
      element('total-pp', 'text', rect(right.x + half + 30, 250, half, 100), {
        text: '{player.pp}',
        style: { size: 92, weight: 700, colour: 'text', font: 'display' },
        enter: motion('rise', 430, { countUp: true, durationMs: 800 }),
        requires: online,
      }),
      element('total-pp-label', 'text', rect(right.x + half + 30, 352, half, 30), {
        text: 'Total performance',
        enter: motion('rise', 430),
        requires: online,
      }),
      element('statistics', 'statGrid', rect(right.x, 410, rightWidth, 96), {
        fields: [
          { label: 'Accuracy', field: 'player.accuracy' },
          { label: 'Play count', field: 'player.playCount' },
          { label: 'Play time', field: 'player.playTime' },
          { label: 'Country rank', field: 'player.countryRank' },
        ],
        style: { size: 36, weight: 700, colour: 'text' },
        enter: motion('rise', 500),
        requires: online,
      }),
      element('play-count', 'playCountGraph', rect(right.x, 530, rightWidth, 300), {
        style: { size: 20 },
        enter: motion('rise', 650),
        requires: online,
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Beatmap card
// ---------------------------------------------------------------------------

/**
 * The beatmap card: title and artist, the star rating, difficulty name, mods and mapper, the BPM,
 * length and max combo as heard with the mods, the website's favourites, plays and ranked date,
 * and the difficulty values as bars.
 */
function beatmapCard(align: Align): SceneTemplate {
  const left = align === 'left';
  const card = left ? rect(110, 200, 1160, 680) : rect(210, 200, 1500, 680);
  const barsWidth = left ? 400 : 500;
  const x = card.x + 60;
  const barsX = card.x + card.width - 60 - barsWidth;
  const factsWidth = barsX - (left ? 40 : 56) - x;
  return {
    id: left ? 'beatmap-card-left' : 'beatmap-card',
    kind: 'beatmapCard',
    name: 'Beatmap card',
    background: CARD_BACKGROUND,
    inMs: CARD_IN_MS,
    outMs: CARD_OUT_MS,
    idealMs: 3800,
    elements: [
      element('card', 'panel', card, { enter: motion('scale', 0) }),
      element('title', 'text', rect(x, 250, card.width - 120, 90), {
        text: '{beatmap.title}',
        style: { size: 76, weight: 800, colour: 'text', font: 'display' },
        enter: motion('rise', 200),
      }),
      element('artist', 'text', rect(x, 342, card.width - 120, 44), {
        text: '{beatmap.artist}',
        style: { size: 34 },
        enter: motion('rise', 280),
      }),
      element('stars', 'text', rect(x, 416, 170, 48), {
        text: '★ {beatmap.stars}',
        style: { size: 30, weight: 800, colour: 'text' },
        enter: motion('rise', 360),
      }),
      element('version', 'text', rect(x + 190, 416, factsWidth - 190, 48), {
        text: '{beatmap.version}',
        style: { size: 34, weight: 600, colour: 'text' },
        enter: motion('rise', 360),
      }),
      element('mods', 'modBadges', rect(x, 480, factsWidth, 40), {
        style: { size: 24, weight: 800, colour: 'text' },
        enter: motion('rise', 380),
      }),
      element('mapper', 'text', rect(x, 540, factsWidth, 40), {
        text: 'mapped by {beatmap.creator}',
        style: { size: 26 },
        enter: motion('rise', 420),
      }),
      element('facts', 'statGrid', rect(x, 600, factsWidth, 96), {
        fields: [
          { label: 'BPM', field: 'beatmap.bpm' },
          { label: 'Length', field: 'beatmap.length' },
          { label: 'Max combo', field: 'beatmap.maxCombo' },
        ],
        style: { size: 34, weight: 700, colour: 'text' },
        enter: motion('rise', 500),
      }),
      element('website', 'statGrid', rect(x, 714, factsWidth, 96), {
        fields: [
          { label: 'Favourites', field: 'beatmap.favourites' },
          { label: 'Plays', field: 'beatmap.playCount' },
          { label: 'Ranked', field: 'beatmap.rankedDate' },
        ],
        style: { size: 34, weight: 700, colour: 'text' },
        enter: motion('rise', 650),
        requires: ['online'],
      }),
      element('difficulty', 'difficultyBars', rect(barsX, 416, barsWidth, 394), {
        style: { size: 30, weight: 700, colour: 'accent' },
        enter: motion('slide', 450),
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * The results: the beatmap across the top; the grade, mods, player, score, combo, accuracy, pp
 * and judgements on the left (for a failed play the F grade and how far it got instead of pp);
 * with the API on the right the player's top plays with this play inserted, its place on the
 * beatmap's leaderboard and the player's total pp before and with it.
 */
function results(): SceneTemplate {
  const online: SceneRequirement[] = ['online'];
  const heading = { size: 22, weight: 600 as const };
  return {
    id: 'results',
    kind: 'results',
    name: 'Results',
    background: CARD_BACKGROUND,
    inMs: CARD_IN_MS,
    outMs: CARD_OUT_MS,
    idealMs: 6500,
    elements: [
      element('header', 'panel', rect(70, 44, 1780, 112), { enter: motion('fade', 80) }),
      element('title', 'text', rect(104, 60, 1080, 50), {
        text: '{beatmap.title} [{beatmap.version}]',
        style: { size: 38, weight: 700, colour: 'text', font: 'display' },
        enter: motion('fade', 80),
      }),
      element('artist', 'text', rect(104, 110, 1080, 30), {
        text: '{beatmap.artist} · mapped by {beatmap.creator}',
        enter: motion('fade', 80),
      }),
      element('stars', 'text', rect(1210, 76, 150, 48), {
        text: '★ {beatmap.stars}',
        style: { size: 24, weight: 800, colour: 'text' },
        enter: motion('fade', 80),
      }),
      element('attributes', 'text', rect(1380, 80, 440, 40), {
        text: 'CS {beatmap.cs}   AR {beatmap.ar}   OD {beatmap.od}   HP {beatmap.hp}',
        style: { size: 24, colour: 'text', align: 'right' },
        enter: motion('fade', 80),
      }),

      element('main', 'panel', rect(70, 176, 720, 790), { enter: motion('slide', 200) }),
      element('grade', 'grade', rect(110, 206, 190, 190), {
        style: { size: 196, weight: 800, colour: 'text', font: 'display' },
        enter: motion('scale', 300, { durationMs: 550 }),
      }),
      element('mods', 'modBadges', rect(334, 226, 420, 40), {
        style: { size: 24, weight: 800, colour: 'text' },
        enter: motion('rise', 550),
      }),
      element('player', 'text', rect(334, 276, 420, 40), {
        text: '{player.name}',
        style: { size: 30, weight: 600, colour: 'text' },
        enter: motion('rise', 550),
      }),
      element('played', 'text', rect(334, 320, 420, 30), {
        text: '{player.playedAt}',
        style: { size: 21 },
        enter: motion('rise', 550),
      }),
      element('score', 'text', rect(110, 420, 640, 96), {
        text: '{play.score}',
        style: { size: 88, weight: 700, colour: 'text', font: 'display' },
        enter: motion('rise', 450, { countUp: true, durationMs: 1100 }),
      }),
      element('combo-accuracy', 'statGrid', rect(110, 534, 640, 100), {
        fields: [
          { label: 'Combo', field: 'play.maxCombo' },
          { label: 'Accuracy', field: 'play.accuracy' },
        ],
        style: { size: 40, weight: 700, colour: 'text' },
        enter: motion('rise', 650),
      }),
      element('pp-box', 'panel', rect(110, 656, 640, 110), {
        style: { colour: 'accent' },
        enter: motion('rise', 800),
        requires: ['pp', 'passed'],
      }),
      element('pp', 'text', rect(134, 668, 380, 86), {
        text: '{play.pp}',
        style: { size: 82, weight: 800, colour: 'text', font: 'display' },
        enter: motion('rise', 850, { countUp: true, durationMs: 900 }),
        requires: ['pp', 'passed'],
      }),
      element('fc-pp', 'text', rect(500, 690, 226, 40), {
        text: 'FC {play.fcPp}',
        style: { size: 28, align: 'right' },
        enter: motion('rise', 850),
        requires: ['pp', 'passed'],
      }),
      element('failed', 'text', rect(110, 664, 640, 44), {
        text: 'FAILED at {play.failedAt} · played {play.failedFraction}',
        style: { size: 30, weight: 700, colour: 'judgement' },
        enter: motion('rise', 800),
        requires: ['failed'],
      }),
      element('failed-progress', 'progressBar', rect(110, 728, 640, 18), {
        enter: motion('rise', 850),
        requires: ['failed'],
      }),
      element('judgements', 'judgementCounts', rect(110, 800, 640, 120), {
        style: { size: 32, weight: 700, colour: 'judgement' },
        enter: motion('rise', 950),
      }),

      element('top-plays-panel', 'panel', rect(816, 176, 1034, 520), {
        enter: motion('slide', 400),
        requires: online,
      }),
      element('top-plays-heading', 'text', rect(846, 196, 974, 30), {
        text: '{player.name} · top plays',
        style: heading,
        enter: motion('slide', 400),
        requires: online,
      }),
      element('top-plays', 'topPlays', rect(846, 236, 974, 440), {
        style: { size: 23, colour: 'text' },
        enter: motion('slide', 400),
        requires: online,
      }),
      element('leaderboard-panel', 'panel', rect(816, 716, 506, 250), {
        enter: motion('rise', 2900),
        requires: online,
      }),
      element('leaderboard-heading', 'text', rect(846, 736, 446, 30), {
        text: 'Map leaderboard',
        style: heading,
        enter: motion('rise', 2900),
        requires: online,
      }),
      element('leaderboard', 'leaderboardPlace', rect(846, 776, 446, 170), {
        style: { size: 64, weight: 800, colour: 'accent', font: 'display' },
        enter: motion('rise', 2900),
        requires: online,
      }),
      element('total-pp-panel', 'panel', rect(1344, 716, 506, 250), {
        enter: motion('rise', 3100),
        requires: online,
      }),
      element('total-pp-heading', 'text', rect(1374, 736, 446, 30), {
        text: 'Player rank',
        style: heading,
        enter: motion('rise', 3100),
        requires: online,
      }),
      element('total-pp-avatar', 'avatar', rect(1374, 796, 76, 76), {
        enter: motion('rise', 3100),
        requires: online,
      }),
      element('total-pp', 'text', rect(1470, 800, 360, 40), {
        text: '{online.totalPp}',
        style: { size: 28, weight: 700, colour: 'text' },
        enter: motion('rise', 3100),
        requires: online,
      }),
      element('total-pp-label', 'text', rect(1470, 842, 360, 30), {
        text: 'Total performance',
        style: { size: 21 },
        enter: motion('rise', 3100),
        requires: online,
      }),

      element('pp-source', 'text', rect(1050, 1026, 800, 30), {
        text: 'pp source: {play.calculator}',
        style: { size: 18, align: 'right' },
        enter: motion('fade', 1200),
        requires: ['pp'],
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Failure cards
// ---------------------------------------------------------------------------

/** What both failure cards show of the play at the fail: score, accuracy, max combo. */
const FAIL_STATISTICS: { label: string; field: SceneField }[] = [
  { label: 'Score', field: 'play.score' },
  { label: 'Accuracy', field: 'play.accuracy' },
  { label: 'Max combo', field: 'play.maxCombo' },
];

/**
 * The `classic` failure card: a centred card with FAILED, the beatmap and player, where the play
 * failed and how much of the beatmap it got through, its statistics and judgements.
 */
function classicFailCard(): SceneTemplate {
  const failed: SceneRequirement[] = ['failed'];
  return {
    id: 'fail-card-classic',
    kind: 'failCard',
    failureStyle: 'classic',
    name: 'Failed card',
    background: { kind: 'beatmap', blur: 28, dim: 0.85, colour: '#14070b' },
    inMs: 450,
    outMs: CARD_OUT_MS,
    idealMs: 2500,
    elements: [
      element('card', 'panel', rect(510, 210, 900, 660), { enter: motion('rise', 0) }),
      element('failed', 'text', rect(560, 250, 800, 140), {
        text: 'FAILED',
        style: { size: 128, weight: 800, colour: 'judgement', align: 'center', font: 'display' },
        enter: motion('scale', 100),
      }),
      element('beatmap', 'text', rect(560, 404, 800, 46), {
        text: '{beatmap.title} [{beatmap.version}]',
        style: { size: 34, weight: 600, colour: 'text', align: 'center' },
        enter: motion('rise', 200),
      }),
      element('player', 'text', rect(560, 454, 800, 34), {
        text: '{beatmap.artist} · played by {player.name}',
        style: { size: 24, align: 'center' },
        enter: motion('rise', 250),
      }),
      element('mods', 'modBadges', rect(560, 498, 800, 34), {
        style: { size: 20, weight: 800, colour: 'text', align: 'center' },
        enter: motion('rise', 250),
      }),
      element('failed-at', 'text', rect(566, 556, 400, 34), {
        text: 'Failed at {play.failedAt}',
        style: { size: 24, colour: 'text' },
        enter: motion('rise', 300),
        requires: failed,
      }),
      element('fraction', 'text', rect(966, 556, 388, 34), {
        text: '{play.failedFraction} of the map',
        style: { size: 24, colour: 'text', align: 'right' },
        enter: motion('rise', 300),
        requires: failed,
      }),
      element('progress', 'progressBar', rect(566, 600, 788, 16), {
        enter: motion('rise', 350),
        requires: failed,
      }),
      element('statistics', 'statGrid', rect(566, 646, 788, 96), {
        fields: FAIL_STATISTICS,
        style: { size: 40, weight: 700, colour: 'text', align: 'center' },
        enter: motion('rise', 400),
      }),
      element('judgements', 'judgementCounts', rect(566, 756, 788, 80), {
        style: { size: 30, weight: 700, colour: 'judgement', align: 'center' },
        enter: motion('rise', 450),
      }),
    ],
  };
}

/**
 * The `freeze` failure card: the FAILED stamp of the effect stays where it landed, with where the
 * play failed under it, and a partial result slides in from the right.
 */
function freezeFailCard(): SceneTemplate {
  const failed: SceneRequirement[] = ['failed'];
  const x = 1284;
  const width = 572;
  return {
    id: 'fail-card-freeze',
    kind: 'failCard',
    failureStyle: 'freeze',
    name: 'Partial result',
    background: { kind: 'beatmap', blur: 12, dim: 0.75, colour: '#101218' },
    inMs: 300,
    outMs: CARD_OUT_MS,
    idealMs: 2500,
    elements: [
      element('stamp', 'stamp', rect(170, 330, 820, 220), {
        style: { size: 150, weight: 800, colour: 'judgement', align: 'center', font: 'display' },
        enter: motion('fade', 0, { durationMs: 200 }),
      }),
      element('stamp-note', 'text', rect(170, 600, 820, 50), {
        text: 'Failed at {play.failedAt} · {play.failedFraction} of the map',
        style: { size: 38, weight: 600, colour: 'text', align: 'center' },
        enter: motion('fade', 0, { durationMs: 200 }),
        requires: failed,
      }),
      element('panel', 'panel', rect(1220, 0, 700, 1080), { enter: motion('slide', 0) }),
      element('heading', 'text', rect(x, 236, width, 34), {
        text: 'PARTIAL RESULT',
        style: { size: 26, weight: 700, colour: 'judgement' },
        enter: motion('slide', 100),
      }),
      element('title', 'text', rect(x, 282, width, 100), {
        text: '{beatmap.title}',
        style: { size: 40, weight: 700, colour: 'text', font: 'display' },
        enter: motion('slide', 150),
      }),
      element('version', 'text', rect(x, 386, width, 36), {
        text: '[{beatmap.version}] · {beatmap.artist}',
        style: { size: 28 },
        enter: motion('slide', 150),
      }),
      element('player', 'text', rect(x, 432, width, 32), {
        text: 'played by {player.name}',
        style: { size: 24 },
        enter: motion('slide', 200),
      }),
      element('mods', 'modBadges', rect(x, 474, width, 34), {
        style: { size: 20, weight: 800, colour: 'text' },
        enter: motion('slide', 200),
      }),
      element('got-through', 'text', rect(x, 536, width, 34), {
        text: 'Got through {play.failedFraction} · {play.failedAt} / {beatmap.length}',
        style: { size: 24, colour: 'text' },
        enter: motion('slide', 250),
        requires: failed,
      }),
      element('progress', 'progressBar', rect(x, 580, width, 16), {
        enter: motion('slide', 250),
        requires: failed,
      }),
      element('statistics', 'statGrid', rect(x, 624, width, 210), {
        fields: [...FAIL_STATISTICS, { label: 'Misses', field: 'play.countMiss' }],
        style: { size: 40, weight: 700, colour: 'text' },
        enter: motion('slide', 300),
      }),
      element('judgements', 'judgementCounts', rect(x, 856, width, 90), {
        style: { size: 28, weight: 700, colour: 'judgement' },
        enter: motion('slide', 350),
      }),
    ],
  };
}

/** The built-in template of a scene; see `builtinSceneTemplate`. */
export function builtinTemplate(
  kind: SceneKind,
  failureStyle: FailureStyle,
  align: Align,
): SceneTemplate {
  switch (kind) {
    case 'playerCard':
      return playerCard(align);
    case 'beatmapCard':
      return beatmapCard(align);
    case 'results':
      return results();
    case 'failCard':
      return failureStyle === 'classic' ? classicFailCard() : freezeFailCard();
  }
}
