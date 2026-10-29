/**
 * The flat scene templates, made for themes of flat plates and condensed numbers (the showcase
 * look): compact intro cards, the showcase results (a large grade in a ring between what the
 * play was played against and what it scored) and a compact failure card.
 *
 * Like the other built-in templates, each describes the scene with all its data present; what is
 * missing is left out when it is drawn and the cards close up around it. Parts the user can leave
 * out are tied to switches of their style (`SceneElement.option`); the switches' keys are listed
 * with each style.
 */

import type { SceneField, SceneRequirement, SceneTemplate } from './scene-data.ts';
import { CARD_IN_MS, CARD_OUT_MS, element, motion, rect } from './template-parts.ts';

/** The flat scenes' background: the beatmap's, blurred and dark (near black without one). */
const FLAT_BACKGROUND: SceneTemplate['background'] = {
  kind: 'beatmap',
  blur: 32,
  dim: 0.82,
  colour: '#0c0c0e',
};

/** A caption above a value: small, muted (the theme's labels: capitals with spacing). */
const CAPTION = { size: 16, weight: 500 as const };
/** A value in the theme's numbers font. */
function figure(size: number): { size: number; weight: 600; colour: 'text'; font: 'numbers' } {
  return { size, weight: 600, colour: 'text', font: 'numbers' };
}

const ONLINE: SceneRequirement[] = ['online'];

// ---------------------------------------------------------------------------
// Player card
// ---------------------------------------------------------------------------

/**
 * The compact player card: the avatar beside the name, with the API the country and four
 * statistics in a row (switch `stats`) and the plays per month across the bottom (switch
 * `playCount`); without it, when the replay was recorded.
 */
export function compactPlayerCard(): SceneTemplate {
  const x = 650;
  const width = 860;
  return {
    id: 'player-card-compact',
    kind: 'playerCard',
    name: 'Compact player card',
    background: FLAT_BACKGROUND,
    inMs: CARD_IN_MS,
    outMs: CARD_OUT_MS,
    idealMs: 3800,
    elements: [
      element('card', 'panel', rect(360, 290, 1200, 500), { enter: motion('scale', 0) }),
      element('avatar', 'avatar', rect(410, 340, 200, 200), { enter: motion('scale', 150) }),
      element('name', 'text', rect(x, 344, width, 80), {
        text: '{player.name}',
        style: { size: 64, weight: 600, colour: 'text', font: 'display' },
        enter: motion('slide', 220),
      }),
      element('played', 'text', rect(x, 432, width, 32), {
        text: 'Replay recorded {player.playedAt}',
        style: { size: 22 },
        enter: motion('slide', 300),
        requires: ['offline'],
      }),
      element('country', 'country', rect(x, 434, 120, 34), {
        style: { size: 16, weight: 800, colour: 'text' },
        enter: motion('slide', 300),
        requires: ONLINE,
      }),
      element('statistics', 'statGrid', rect(x, 490, width, 96), {
        fields: [
          { label: 'Global rank', field: 'player.globalRank' },
          { label: 'Performance', field: 'player.pp' },
          { label: 'Accuracy', field: 'player.accuracy' },
          { label: 'Play count', field: 'player.playCount' },
        ],
        style: figure(32),
        enter: motion('rise', 420, { countUp: true, durationMs: 700 }),
        requires: ONLINE,
        option: 'stats',
      }),
      element('play-count', 'playCountGraph', rect(410, 620, 1100, 120), {
        style: { size: 16 },
        enter: motion('rise', 560),
        requires: ONLINE,
        option: 'playCount',
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Beatmap card
// ---------------------------------------------------------------------------

/**
 * The compact beatmap card: title, artist, star rating, difficulty, mods and mapper, then rows
 * of figures: BPM, length and max combo as heard; CS, AR, OD and HP (switch `difficulty`); with
 * the API the website's favourites, plays and ranked date (switch `website`).
 */
export function compactBeatmapCard(): SceneTemplate {
  const x = 410;
  const width = 1100;
  return {
    id: 'beatmap-card-compact',
    kind: 'beatmapCard',
    name: 'Compact beatmap card',
    background: FLAT_BACKGROUND,
    inMs: CARD_IN_MS,
    outMs: CARD_OUT_MS,
    idealMs: 3600,
    elements: [
      element('card', 'panel', rect(360, 240, 1200, 600), { enter: motion('scale', 0) }),
      element('title', 'text', rect(x, 280, width, 76), {
        text: '{beatmap.title}',
        style: { size: 60, weight: 600, colour: 'text', font: 'display' },
        enter: motion('slide', 160),
      }),
      element('artist', 'text', rect(x, 356, width, 40), {
        text: '{beatmap.artist}',
        style: { size: 28 },
        enter: motion('slide', 220),
      }),
      element('stars', 'text', rect(x, 412, 150, 40), {
        text: '★ {beatmap.stars}',
        style: { size: 24, weight: 700, colour: 'stars', font: 'numbers' },
        enter: motion('slide', 280),
      }),
      element('version', 'text', rect(x + 166, 412, 560, 40), {
        text: '{beatmap.version}',
        style: { size: 28, weight: 600, colour: 'text' },
        enter: motion('slide', 280),
      }),
      element('mods', 'modBadges', rect(x + 740, 412, 360, 40), {
        style: { size: 20, weight: 800, colour: 'text', align: 'right' },
        enter: motion('slide', 300),
      }),
      element('mapper', 'text', rect(x, 460, width, 32), {
        text: 'mapped by {beatmap.creator}',
        style: { size: 20 },
        enter: motion('slide', 320),
      }),
      element('facts', 'statGrid', rect(x, 512, width, 88), {
        fields: [
          { label: 'BPM', field: 'beatmap.bpm' },
          { label: 'Length', field: 'beatmap.length' },
          { label: 'Max combo', field: 'beatmap.maxCombo' },
        ],
        style: figure(32),
        enter: motion('rise', 420),
      }),
      element('difficulty', 'statGrid', rect(x, 612, width, 88), {
        fields: [
          { label: 'CS', field: 'beatmap.cs' },
          { label: 'AR', field: 'beatmap.ar' },
          { label: 'OD', field: 'beatmap.od' },
          { label: 'HP', field: 'beatmap.hp' },
        ],
        style: figure(32),
        enter: motion('rise', 520),
        option: 'difficulty',
      }),
      element('website', 'statGrid', rect(x, 712, width, 88), {
        fields: [
          { label: 'Favourites', field: 'beatmap.favourites' },
          { label: 'Plays', field: 'beatmap.playCount' },
          { label: 'Ranked', field: 'beatmap.rankedDate' },
        ],
        style: figure(32),
        enter: motion('rise', 620),
        requires: ONLINE,
        option: 'website',
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** A caption and the value under it, in the results' right column. */
function stat(
  id: string,
  label: string,
  value: string,
  y: number,
  size: number,
  delayMs: number,
  extra: { countUp?: boolean } = {},
) {
  const x = 1330;
  const width = 534;
  return [
    element(`${id}-label`, 'text', rect(x, y, width, 24), {
      text: label,
      style: CAPTION,
      enter: motion('slide', delayMs),
    }),
    element(id, 'text', rect(x, y + 26, width, size + 12), {
      text: value,
      style: figure(size),
      enter: motion('slide', delayMs, extra.countUp ? { countUp: true, durationMs: 900 } : {}),
    }),
  ];
}

/**
 * The showcase results: a bar across the top with the beatmap and its CS, AR, OD and HP; in the
 * middle the grade in a large ring, framed by corner marks (switch `corners`), with the mods
 * under it; on the right the score, combo, accuracy, pp (or where a failed play failed) and the
 * judgements; on the left the strain graph (switch `strain`) and, with the API, the place on the
 * beatmap's leaderboard and the player's total pp (switch `ranking`); the pp's source at the
 * bottom (switch `ppSource`). Without the left column the ring and the figures centre
 * themselves.
 */
export function showcaseResults(): SceneTemplate {
  const header = (id: string, label: string, field: SceneField, x: number) => [
    element(`${id}-label`, 'text', rect(x, 34, 36, 30), {
      text: label,
      style: CAPTION,
      enter: motion('fade', 60),
    }),
    element(id, 'text', rect(x + 40, 24, 90, 48), {
      text: `{${field}}`,
      style: figure(32),
      enter: motion('fade', 60),
    }),
  ];
  const paid: SceneRequirement[] = ['pp', 'passed'];
  return {
    id: 'results-showcase',
    kind: 'results',
    name: 'Showcase results',
    background: FLAT_BACKGROUND,
    inMs: CARD_IN_MS,
    outMs: CARD_OUT_MS,
    idealMs: 6000,
    elements: [
      element('header', 'panel', rect(0, 0, 1920, 96), { enter: motion('fade', 0) }),
      ...header('cs', 'CS', 'beatmap.cs', 56),
      ...header('ar', 'AR', 'beatmap.ar', 200),
      element('title', 'text', rect(360, 22, 1200, 52), {
        text: '{beatmap.artist} – {beatmap.title} [{beatmap.version}]',
        style: { size: 32, weight: 600, colour: 'text', align: 'center', font: 'display' },
        enter: motion('fade', 60),
      }),
      ...header('od', 'OD', 'beatmap.od', 1594),
      ...header('hp', 'HP', 'beatmap.hp', 1734),

      element('strain-panel', 'panel', rect(56, 150, 380, 250), {
        enter: motion('slide', 300),
        option: 'strain',
      }),
      element('strain-heading', 'text', rect(76, 166, 340, 24), {
        text: 'Strain',
        style: CAPTION,
        enter: motion('slide', 300),
        option: 'strain',
      }),
      element('strain', 'strainGraph', rect(76, 204, 340, 176), {
        enter: motion('slide', 300),
        option: 'strain',
      }),
      element('leaderboard-panel', 'panel', rect(56, 420, 380, 200), {
        enter: motion('slide', 2400),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('leaderboard-heading', 'text', rect(76, 436, 340, 24), {
        text: 'Map leaderboard',
        style: CAPTION,
        enter: motion('slide', 2400),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('leaderboard', 'leaderboardPlace', rect(76, 472, 340, 128), {
        style: { size: 56, weight: 600, colour: 'accent', font: 'numbers' },
        enter: motion('slide', 2400),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('total-pp-panel', 'panel', rect(56, 640, 380, 150), {
        enter: motion('slide', 2600),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('total-pp-heading', 'text', rect(76, 656, 340, 24), {
        text: 'Player rank',
        style: CAPTION,
        enter: motion('slide', 2600),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('total-pp-avatar', 'avatar', rect(76, 696, 64, 64), {
        enter: motion('slide', 2600),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('total-pp', 'text', rect(156, 698, 260, 34), {
        text: '{online.totalPp}',
        style: { ...figure(26) },
        enter: motion('slide', 2600),
        requires: ONLINE,
        option: 'ranking',
      }),
      element('total-pp-label', 'text', rect(156, 734, 260, 24), {
        text: 'Total performance',
        style: CAPTION,
        enter: motion('slide', 2600),
        requires: ONLINE,
        option: 'ranking',
      }),

      element('corners', 'corners', rect(630, 170, 660, 660), {
        style: { size: 40, colour: 'accent' },
        enter: motion('scale', 200),
        option: 'corners',
      }),
      element('grade', 'gradeRing', rect(660, 200, 600, 600), {
        style: { size: 420, weight: 600, colour: 'text', font: 'numbers' },
        enter: motion('scale', 250, { durationMs: 600 }),
      }),
      element('mods', 'modBadges', rect(660, 772, 600, 40), {
        style: { size: 22, weight: 800, colour: 'text', align: 'center' },
        enter: motion('rise', 650),
      }),

      ...stat('score', 'Score', '{play.score}', 214, 68, 400, { countUp: true }),
      ...stat('combo', 'Combo', '{play.maxCombo}', 334, 48, 500),
      element('map-combo', 'text', rect(1564, 334, 300, 24), {
        text: 'of {beatmap.maxCombo}',
        style: { size: 18, align: 'right', font: 'numbers' },
        enter: motion('slide', 500),
      }),
      ...stat('accuracy', 'Accuracy', '{play.accuracy}', 434, 48, 600),
      element('pp-label', 'text', rect(1330, 534, 534, 24), {
        text: 'Performance',
        style: CAPTION,
        enter: motion('slide', 700),
        requires: paid,
      }),
      element('pp-box', 'panel', rect(1330, 562, 300, 84), {
        style: { colour: 'accent' },
        enter: motion('slide', 700),
        requires: paid,
      }),
      element('pp', 'text', rect(1352, 570, 256, 68), {
        text: '{play.pp}',
        style: figure(52),
        enter: motion('slide', 700, { countUp: true, durationMs: 900 }),
        requires: paid,
      }),
      element('fc-pp', 'text', rect(1650, 590, 214, 32), {
        text: 'if FC {play.fcPp}',
        style: { size: 20, align: 'right', font: 'numbers' },
        enter: motion('slide', 760),
        requires: paid,
      }),
      element('failed', 'text', rect(1330, 562, 534, 40), {
        text: 'FAILED at {play.failedAt} · played {play.failedFraction}',
        style: { size: 26, weight: 600, colour: 'judgement' },
        enter: motion('slide', 700),
        requires: ['failed'],
      }),
      element('failed-progress', 'progressBar', rect(1330, 618, 534, 14), {
        enter: motion('slide', 760),
        requires: ['failed'],
      }),
      element('judgements', 'judgementTiles', rect(1330, 676, 534, 112), {
        style: figure(34),
        enter: motion('rise', 850),
      }),

      element('pp-source', 'text', rect(1130, 1026, 734, 26), {
        text: 'pp source: {play.calculator}',
        style: { size: 15, align: 'right' },
        enter: motion('fade', 1200),
        requires: ['pp'],
        option: 'ppSource',
      }),
    ],
  };
}

// ---------------------------------------------------------------------------
// Failure card
// ---------------------------------------------------------------------------

/**
 * The compact failure card: FAILED, the beatmap, player and mods, where the play failed and how
 * much of the beatmap it got through, its score, accuracy and max combo, and its judgements
 * (switch `judgements`).
 */
export function compactFailCard(): SceneTemplate {
  const x = 600;
  const width = 720;
  const failed: SceneRequirement[] = ['failed'];
  return {
    id: 'fail-card-compact',
    kind: 'failCard',
    name: 'Compact failure card',
    background: { ...FLAT_BACKGROUND, dim: 0.86 },
    inMs: 400,
    outMs: CARD_OUT_MS,
    idealMs: 2500,
    elements: [
      element('card', 'panel', rect(560, 250, 800, 580), { enter: motion('rise', 0) }),
      element('failed', 'text', rect(x, 290, width, 110), {
        text: 'FAILED',
        style: { size: 96, weight: 700, colour: 'judgement', align: 'center', font: 'display' },
        enter: motion('scale', 80),
      }),
      element('beatmap', 'text', rect(x, 410, width, 40), {
        text: '{beatmap.title} [{beatmap.version}]',
        style: { size: 28, weight: 600, colour: 'text', align: 'center' },
        enter: motion('rise', 160),
      }),
      element('player', 'text', rect(x, 452, width, 30), {
        text: 'played by {player.name}',
        style: { size: 20, align: 'center' },
        enter: motion('rise', 200),
      }),
      element('mods', 'modBadges', rect(x, 492, width, 32), {
        style: { size: 18, weight: 800, colour: 'text', align: 'center' },
        enter: motion('rise', 200),
      }),
      element('failed-at', 'text', rect(x, 546, 360, 30), {
        text: 'Failed at {play.failedAt}',
        style: { size: 22, colour: 'text', font: 'numbers' },
        enter: motion('rise', 260),
        requires: failed,
      }),
      element('fraction', 'text', rect(x + 360, 546, 360, 30), {
        text: '{play.failedFraction} of the map',
        style: { size: 22, colour: 'text', align: 'right', font: 'numbers' },
        enter: motion('rise', 260),
        requires: failed,
      }),
      element('progress', 'progressBar', rect(x, 586, width, 12), {
        enter: motion('rise', 300),
        requires: failed,
      }),
      element('statistics', 'statGrid', rect(x, 620, width, 88), {
        fields: [
          { label: 'Score', field: 'play.score' },
          { label: 'Accuracy', field: 'play.accuracy' },
          { label: 'Max combo', field: 'play.maxCombo' },
        ],
        style: { ...figure(32), align: 'center' },
        enter: motion('rise', 360),
      }),
      element('judgements', 'judgementTiles', rect(x, 720, width, 70), {
        style: figure(26),
        enter: motion('rise', 420),
        option: 'judgements',
      }),
    ],
  };
}
