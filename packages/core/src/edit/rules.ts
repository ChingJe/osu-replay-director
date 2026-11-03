/**
 * Time line rules: how a new time line is laid out from a play (which cards, how long, the
 * failure effect, the music of the cards, the HUD across cuts) and the transition new cuts start
 * with. A style profile's `timeline` part keeps them; `buildEditTimeline` applies them.
 */

import { boolean, firstProblem, number, object, oneOf } from '../field-checks.ts';
import { checkTransition } from './check-clips.ts';
import type { Transition } from './edit-timeline.ts';
import { FAIL_CLIP_LIMITS, SCENE_CLIP_LIMITS } from './limits.ts';
import { FAILURE_STYLES, HUD_CONTINUITY } from './play-facts.ts';
import type { FailureStyle, HudContinuity } from './play-facts.ts';

/** A card: whether a new time line has it, and for how long (`SCENE_CLIP_LIMITS`). */
export interface CardRule {
  enabled: boolean;
  duration: number;
}

export interface TimelineRules {
  /**
   * The intro's cards, player card then beatmap card. `music`: `preview` plays the song under
   * them from its preview point (40 % into the song when it has none), one song clip per card
   * continuing the one before; `none`, no music.
   */
  intro: { playerCard: CardRule; beatmapCard: CardRule; music: 'preview' | 'none' };
  /** The results card; `continue` plays the song on under it at the play's rate from where the play stopped. */
  outro: { results: CardRule; music: 'continue' | 'none' };
  /**
   * A failed play: the failure effect (`style`, `effectMs` within `FAIL_CLIP_LIMITS`), then the
   * failure card when `card.enabled`, then the results only when `continueToOutro`.
   */
  failure: { style: FailureStyle; effectMs: number; card: CardRule; continueToOutro: boolean };
  hudContinuity: HudContinuity;
  /** The transition a new cut starts with. */
  transition: Transition;
}

export const DEFAULT_TIMELINE_RULES: Readonly<TimelineRules> = Object.freeze({
  intro: Object.freeze({
    playerCard: Object.freeze({ enabled: true, duration: 5000 }),
    beatmapCard: Object.freeze({ enabled: true, duration: 5000 }),
    music: 'preview',
  }),
  outro: Object.freeze({
    results: Object.freeze({ enabled: true, duration: 9000 }),
    music: 'continue',
  }),
  failure: Object.freeze({
    style: 'freeze',
    effectMs: 1500,
    card: Object.freeze({ enabled: true, duration: 4500 }),
    continueToOutro: false,
  }),
  hudContinuity: 'continue',
  transition: Object.freeze({ kind: 'cut' }),
});

function checkCard(value: unknown, path: string): void {
  const fields = object(value, path, ['enabled', 'duration']);
  boolean(fields.enabled, `${path}.enabled`);
  number(fields.duration, `${path}.duration`, SCENE_CLIP_LIMITS.min, SCENE_CLIP_LIMITS.max);
}

/**
 * Throws `Invalid` at the first field of `value` that is not valid `TimelineRules`.
 */
export function checkTimelineRules(value: unknown, path: string): void {
  const fields = object(value, path, ['intro', 'outro', 'failure', 'hudContinuity', 'transition']);
  const intro = object(fields.intro, `${path}.intro`, ['playerCard', 'beatmapCard', 'music']);
  checkCard(intro.playerCard, `${path}.intro.playerCard`);
  checkCard(intro.beatmapCard, `${path}.intro.beatmapCard`);
  oneOf(intro.music, `${path}.intro.music`, ['preview', 'none']);
  const outro = object(fields.outro, `${path}.outro`, ['results', 'music']);
  checkCard(outro.results, `${path}.outro.results`);
  oneOf(outro.music, `${path}.outro.music`, ['continue', 'none']);
  const failure = object(fields.failure, `${path}.failure`, [
    'style',
    'effectMs',
    'card',
    'continueToOutro',
  ]);
  oneOf(failure.style, `${path}.failure.style`, FAILURE_STYLES);
  number(failure.effectMs, `${path}.failure.effectMs`, FAIL_CLIP_LIMITS.min, FAIL_CLIP_LIMITS.max);
  checkCard(failure.card, `${path}.failure.card`);
  boolean(failure.continueToOutro, `${path}.failure.continueToOutro`);
  oneOf(fields.hudContinuity, `${path}.hudContinuity`, HUD_CONTINUITY);
  checkTransition(fields.transition, `${path}.transition`);
}

/** Why `value` is not `TimelineRules`; null when it is. */
export function timelineRulesProblem(value: unknown): string | null {
  return firstProblem(() => checkTimelineRules(value, 'rules'));
}
