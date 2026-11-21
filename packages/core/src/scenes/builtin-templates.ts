/**
 * The built-in scene template: the results (with top plays; a failed play's results show where
 * it failed instead of its pp). The player card and the beatmap card are style packs.
 *
 * Every rectangle is in the pixels of a 1920x1080 frame. A template describes the scene with all
 * its data present; elements whose data is missing are left out when it is drawn, and a panel
 * then shrinks to what is left of its content (see the scene renderer), so that a card without
 * the osu! API is smaller rather than half empty.
 *
 * Delays: the card first, then its parts with short staggered delays, all
 * within `idealMs` so that a scene of the ideal length shows everything for a while.
 */

import type { SceneRequirement, SceneTemplate } from './scene-data.ts';
import { CARD_IN_MS, CARD_OUT_MS, element, motion, rect } from './template-parts.ts';

/**
 * The intro cards' background: the beatmap's, blurred and dimmed, or a dark blue without a
 * picture. A card draws none itself; this is what the background clip under it starts with.
 */
const CARD_BACKGROUND: SceneTemplate['background'] = {
  blur: 28,
  dim: 0.7,
  colour: '#0c1220',
};

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * The results: the beatmap across the top; the grade, mods, player, score, combo, accuracy, pp
 * and judgements on the left (for a failed play the F grade and how far it got instead of pp);
 * with the API on the right the player's top plays with this play inserted, its place on the
 * beatmap's leaderboard and the player's total pp before and with it.
 */
export function resultsTemplate(): SceneTemplate {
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
        style: { size: 24, weight: 800, colour: 'stars' },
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
      // A failed play shows the difficulty of the whole beatmap with where it failed in the place
      // of the pp (the curve is a tile under the two texts); without the difficulty, where it
      // failed and a bar of how far it got.
      element('failed-curve', 'strainGraph', rect(110, 656, 640, 118), {
        enter: motion('rise', 800),
        requires: ['failed', 'strains'],
        failPoint: true,
        plate: true,
      }),
      element('failed-at', 'text', rect(128, 662, 330, 40), {
        text: 'FAILED at {play.failedAt}',
        style: { size: 28, weight: 700, colour: 'judgement' },
        enter: motion('rise', 800),
        requires: ['failed', 'strains'],
      }),
      element('failed-fraction', 'text', rect(470, 668, 262, 32), {
        text: '{play.failedFraction} of the map',
        style: { size: 22, colour: 'text', align: 'right' },
        enter: motion('rise', 800),
        requires: ['failed', 'strains'],
      }),
      element('failed', 'text', rect(110, 664, 640, 44), {
        text: 'FAILED at {play.failedAt} · played {play.failedFraction}',
        style: { size: 30, weight: 700, colour: 'judgement' },
        enter: motion('rise', 800),
        requires: ['failed', 'noStrains'],
      }),
      element('failed-progress', 'progressBar', rect(110, 728, 640, 18), {
        enter: motion('rise', 850),
        requires: ['failed', 'noStrains'],
      }),
      element('judgements', 'judgementCounts', rect(110, 800, 640, 120), {
        style: { size: 32, weight: 700, colour: 'judgement' },
        enter: motion('rise', 950),
      }),

      element('top-plays-panel', 'panel', rect(816, 176, 1034, 520), {
        enter: motion('slide', 400),
        requires: online,
      }),
      element('top-plays', 'topPlays', rect(846, 196, 974, 480), {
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

      element('pp-source', 'text', rect(1050, 1026, 800, 30), {
        text: 'pp source: {play.calculator}',
        style: { size: 18, align: 'right' },
        enter: motion('fade', 1200),
        requires: ['pp'],
      }),
    ],
  };
}
