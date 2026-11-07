/**
 * Time line rules: how a new time line is laid out from a play (which cards, how long, the
 * failure effect, the music of the cards, the HUD across cuts) and the transition new cuts start
 * with. A layout preset's `timeline` part keeps them; `buildEditTimeline` applies them.
 */

import { boolean, number, object, oneOf } from '../field-checks.ts';
import { checkJoinTransition } from './check-clips.ts';
import { checkMasterBus } from './check-edit-timeline.ts';
import type { MasterBus, Transition } from './edit-timeline.ts';
import { FAIL_CLIP_LIMITS, SCENE_CLIP_LIMITS, VOLUME_LIMITS } from './limits.ts';
import { FAILURE_STYLES, HUD_CONTINUITY } from './play-facts.ts';
import type { FailureStyle, HudContinuity } from './play-facts.ts';

/** A card: whether a new time line has it, and for how long (`SCENE_CLIP_LIMITS`). */
export interface CardRule {
  enabled: boolean;
  duration: number;
}

/**
 * How a new time line is mixed: the faders of the game sound track and the cards' music track,
 * the stems of every game sound clip, and the master bus.
 */
export interface TimelineMixRules {
  /** The "Gameplay audio" track's fader and the stems of each game sound clip, dB. */
  gameplay: {
    volumeDb: number;
    stems: { musicDb: number; hitsoundsDb: number; effectsDb: number };
  };
  /** The "Card music" track's fader, dB. */
  cardMusic: { volumeDb: number };
  master: MasterBus;
}

export interface TimelineRules {
  /**
   * The intro's cards, player card then beatmap card. `music`: `preview` plays the song under
   * them from its preview point (40 % into the song when it has none), one song clip per card
   * continuing the one before; `none`, no music (the default: a song can still be added under
   * the cards).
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
  /** The transition a new cut between two plays starts with (centred, no gameplay sound to fade). */
  transition: Transition;
  /**
   * The transition a new join with a card starts with (a card and a play, a failure effect and the
   * failure card, two cards). Between two cards it is used centred and without the gameplay sound.
   */
  cardTransition: Transition;
  /** How a new time line is mixed. */
  mix: TimelineMixRules;
}

/** The mix of a new time line: every fader at 0 dB, the master normalised to YouTube's loudness. */
export const DEFAULT_MIX_RULES: Readonly<TimelineMixRules> = Object.freeze({
  gameplay: Object.freeze({
    volumeDb: 0,
    stems: Object.freeze({ musicDb: 0, hitsoundsDb: 0, effectsDb: 0 }),
  }),
  cardMusic: Object.freeze({ volumeDb: 0 }),
  master: Object.freeze({ volumeDb: 0, normalize: true, targetLufs: -14 }),
});

export const DEFAULT_TIMELINE_RULES: Readonly<TimelineRules> = Object.freeze({
  intro: Object.freeze({
    playerCard: Object.freeze({ enabled: true, duration: 5000 }),
    beatmapCard: Object.freeze({ enabled: true, duration: 5000 }),
    music: 'none',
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
  cardTransition: Object.freeze({
    kind: 'crossfade',
    durationMs: 800,
    align: 'card',
    fadeGameplaySound: false,
  }),
  mix: DEFAULT_MIX_RULES,
});

function checkCard(value: unknown, path: string): void {
  const fields = object(value, path, ['enabled', 'duration']);
  boolean(fields.enabled, `${path}.enabled`);
  number(fields.duration, `${path}.duration`, SCENE_CLIP_LIMITS.min, SCENE_CLIP_LIMITS.max);
}

function checkFader(value: unknown, path: string): void {
  number(value, path, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
}

function checkMixRules(value: unknown, path: string): void {
  const fields = object(value, path, ['gameplay', 'cardMusic', 'master']);
  const gameplay = object(fields.gameplay, `${path}.gameplay`, ['volumeDb', 'stems']);
  checkFader(gameplay.volumeDb, `${path}.gameplay.volumeDb`);
  const stems = object(gameplay.stems, `${path}.gameplay.stems`, [
    'musicDb',
    'hitsoundsDb',
    'effectsDb',
  ]);
  for (const stem of ['musicDb', 'hitsoundsDb', 'effectsDb']) {
    number(
      stems[stem],
      `${path}.gameplay.stems.${stem}`,
      VOLUME_LIMITS.gain.min,
      VOLUME_LIMITS.gain.max,
    );
  }
  const cardMusic = object(fields.cardMusic, `${path}.cardMusic`, ['volumeDb']);
  checkFader(cardMusic.volumeDb, `${path}.cardMusic.volumeDb`);
  checkMasterBus(fields.master, `${path}.master`);
}

/**
 * Throws `Invalid` at the first field of `value` that is not valid `TimelineRules`.
 */
export function checkTimelineRules(value: unknown, path: string): void {
  const fields = object(value, path, [
    'intro',
    'outro',
    'failure',
    'hudContinuity',
    'transition',
    'cardTransition',
    'mix',
  ]);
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
  checkJoinTransition(fields.transition, `${path}.transition`, { kind: 'play' });
  // A card join takes the same transitions on either side of the card.
  checkJoinTransition(fields.cardTransition, `${path}.cardTransition`, {
    kind: 'card',
    card: 'left',
  });
  checkMixRules(fields.mix, `${path}.mix`);
}
