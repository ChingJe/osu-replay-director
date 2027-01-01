/**
 * Time line rules: how a new time line is laid out from a play (which cards, how long, the
 * failure effect, the music of the cards). A layout preset's `timeline` part keeps them; `buildEditTimeline` applies them.
 */

import { boolean, number, object, oneOf } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { checkSecondPlay } from './check-second-play.ts';
import { checkMasterBus } from './check-edit-timeline.ts';
import type { GameStems, MasterBus, TransitionKind } from './edit-timeline.ts';
import { CARD_RULE_LIMITS, FAIL_CLIP_LIMITS, TRANSITION_LIMITS, VOLUME_LIMITS } from './limits.ts';

/** A card: whether a new time line has it, and for how long (`CARD_RULE_LIMITS`). */
export interface CardRule {
  enabled: boolean;
  duration: number;
}

export interface GameplayMix {
  volumeDb: number;
  stems: GameStems;
}

interface SecondPlayMix extends GameplayMix {
  play: 2;
}

/**
 * How a new time line is mixed: the faders of the game sound track and the cards' music track,
 * the stems of every game sound clip, and the master bus.
 */
export interface TimelineMixRules {
  /** The "Gameplay audio" track's fader and the stems of each game sound clip, dB; of two plays, the first's. */
  gameplay: GameplayMix;
  /** Only for a video of two plays side by side: the same of the second. */
  others?: [SecondPlayMix];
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
  /**
   * The results card, after the play or, for a failed play, after the failure effect. `continue`
   * plays the song on under it at the play's rate from where the play stopped; only a play that
   * was passed has it (a failed play's results have no music, one can be added under them).
   */
  outro: { results: CardRule; music: 'continue' | 'none' };
  /**
   * A failed play: the failure effect (`effectMs` within `FAIL_CLIP_LIMITS`), then the results.
   * `out`: the transition at the end of the effect (null: none).
   */
  failure: { effectMs: number; out: TransitionSpec | null };
  /**
   * The transitions of the cards of a new time line (null: none). `intro.in` is on the start of
   * the first intro card and `intro.out` on the end of the last (the background changes with
   * the latter); `results` are on the two ends of the results card.
   */
  transitions: { intro: CardEdgeRules; results: CardEdgeRules };
  /** How a new time line is mixed. */
  mix: TimelineMixRules;
}

/** A transition to put somewhere: its kind and length (`TRANSITION_LIMITS`). */
export interface TransitionSpec {
  kind: TransitionKind;
  durationMs: number;
}

/** The transitions on the two ends of a card, or of a row of cards. */
export interface CardEdgeRules {
  in: TransitionSpec | null;
  out: TransitionSpec | null;
}

/** Of the second play, which has the same song and the same hits: only what it alone does is heard. */
const BESIDE: Readonly<GameStems> = Object.freeze({ musicDb: -60, hitsoundsDb: -60, effectsDb: 0 });

/** How `mix` has the second of two plays; rules of one play say nothing of it. */
export function secondPlayMix(mix: Readonly<TimelineMixRules>): GameplayMix {
  return mix.others?.[0] ?? { volumeDb: mix.gameplay.volumeDb, stems: BESIDE };
}

/** The mix of a new time line: every fader at 0 dB, the master normalised to YouTube's loudness. */
const DEFAULT_MIX_RULES: Readonly<TimelineMixRules> = Object.freeze({
  gameplay: Object.freeze({
    volumeDb: 0,
    stems: Object.freeze({ musicDb: 0, hitsoundsDb: 0, effectsDb: 0 }),
  }),
  cardMusic: Object.freeze({ volumeDb: 0 }),
  master: Object.freeze({ volumeDb: 0, normalize: true, targetLufs: -14 }),
});

export const DEFAULT_TIMELINE_RULES: Readonly<TimelineRules> = Object.freeze({
  intro: Object.freeze({
    playerCard: Object.freeze({ enabled: true, duration: 3000 }),
    beatmapCard: Object.freeze({ enabled: true, duration: 3000 }),
    music: 'none',
  }),
  outro: Object.freeze({
    results: Object.freeze({ enabled: true, duration: 9000 }),
    music: 'continue',
  }),
  failure: Object.freeze({
    effectMs: 1500,
    out: Object.freeze({ kind: 'crossDissolve', durationMs: 500 }),
  }),
  transitions: Object.freeze({
    intro: Object.freeze({
      in: Object.freeze({ kind: 'dipToBlack', durationMs: 500 }),
      out: Object.freeze({ kind: 'crossDissolve', durationMs: 500 }),
    }),
    results: Object.freeze({
      in: Object.freeze({ kind: 'crossDissolve', durationMs: 500 }),
      out: Object.freeze({ kind: 'dipToBlack', durationMs: 1000 }),
    }),
  }),
  mix: DEFAULT_MIX_RULES,
});

function checkCard(value: unknown, path: string): void {
  const fields = object(value, path, ['enabled', 'duration']);
  boolean(fields.enabled, `${path}.enabled`);
  number(fields.duration, `${path}.duration`, CARD_RULE_LIMITS.min, CARD_RULE_LIMITS.max);
}

function checkSpec(value: unknown, path: string): void {
  if (value === null) return;
  const fields = object(value, path, ['kind', 'durationMs']);
  oneOf(fields.kind, `${path}.kind`, ['crossDissolve', 'dipToBlack']);
  number(fields.durationMs, `${path}.durationMs`, TRANSITION_LIMITS.min, TRANSITION_LIMITS.max);
}

function checkEdges(value: unknown, path: string): void {
  const fields = object(value, path, ['in', 'out']);
  checkSpec(fields.in, `${path}.in`);
  checkSpec(fields.out, `${path}.out`);
}

function checkFader(value: unknown, path: string): void {
  number(value, path, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
}

function checkGameplayMix({ volumeDb, stems }: Fields, path: string): void {
  checkFader(volumeDb, `${path}.volumeDb`);
  const levels = object(stems, `${path}.stems`, ['musicDb', 'hitsoundsDb', 'effectsDb']);
  for (const [stem, level] of Object.entries(levels)) {
    number(level, `${path}.stems.${stem}`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  }
}

function checkMixRules(value: unknown, path: string, plays: 1 | 2): void {
  const fields = object(value, path, [
    'gameplay',
    'cardMusic',
    'master',
    ...(plays === 1 ? [] : ['others']),
  ]);
  const gameplay = object(fields.gameplay, `${path}.gameplay`, ['volumeDb', 'stems']);
  checkGameplayMix(gameplay, `${path}.gameplay`);
  if (plays === 2) {
    const second = checkSecondPlay(fields.others, `${path}.others`, ['volumeDb', 'stems']);
    checkGameplayMix(second, `${path}.others[0]`);
  }
  const cardMusic = object(fields.cardMusic, `${path}.cardMusic`, ['volumeDb']);
  checkFader(cardMusic.volumeDb, `${path}.cardMusic.volumeDb`);
  checkMasterBus(fields.master, `${path}.master`);
}

/**
 * Throws `Invalid` at the first field of `value` that is not valid `TimelineRules` for a video of
 * `plays`.
 */
export function checkTimelineRules(value: unknown, path: string, plays: 1 | 2 = 1): void {
  const fields = object(value, path, ['intro', 'outro', 'failure', 'transitions', 'mix']);
  const intro = object(fields.intro, `${path}.intro`, ['playerCard', 'beatmapCard', 'music']);
  checkCard(intro.playerCard, `${path}.intro.playerCard`);
  checkCard(intro.beatmapCard, `${path}.intro.beatmapCard`);
  oneOf(intro.music, `${path}.intro.music`, ['preview', 'none']);
  const outro = object(fields.outro, `${path}.outro`, ['results', 'music']);
  checkCard(outro.results, `${path}.outro.results`);
  oneOf(outro.music, `${path}.outro.music`, ['continue', 'none']);
  const failure = object(fields.failure, `${path}.failure`, ['effectMs', 'out']);
  number(failure.effectMs, `${path}.failure.effectMs`, FAIL_CLIP_LIMITS.min, FAIL_CLIP_LIMITS.max);
  checkSpec(failure.out, `${path}.failure.out`);
  const transitions = object(fields.transitions, `${path}.transitions`, ['intro', 'results']);
  checkEdges(transitions.intro, `${path}.transitions.intro`);
  checkEdges(transitions.results, `${path}.transitions.results`);
  checkMixRules(fields.mix, `${path}.mix`, plays);
}
