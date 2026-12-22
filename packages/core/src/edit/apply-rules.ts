/**
 * Time line rules and a time line that exists: `timelineRulesOf` reads the rules a time line
 * comes to, for keeping them in a layout preset (`withCardsWithinRules`), and
 * `withFailureStyleAndMix` gives a time line what the rules of a layout preset applied to it carry:
 * the failure effect's style and the mix.
 * Nothing else of the rules reaches a time line that exists: the cards' lengths, switches,
 * transitions and music are what the user cut, and stay.
 */

import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { TIME_EPSILON, clipEnd } from './clips.ts';
import type { AudioTrack, EditTimeline, GameplayAudioClip, SceneClip } from './edit-timeline.ts';
import { CARD_RULE_LIMITS } from './limits.ts';
import type { CardRule, TimelineRules } from './rules.ts';
import { ruleTransitionsOf } from './rule-transitions.ts';
import { structureTracks } from './structure-tracks.ts';

/** The kinds of card the intro is made of. */
const INTRO_SCENES: readonly SceneKind[] = ['playerCard', 'beatmapCard'];

/**
 * The cards of `timeline` that are on, by kind, each kind in order of start: a card that is
 * disabled is off, as one that was deleted is.
 */
function cardsOn(timeline: Readonly<EditTimeline>): Map<SceneKind, SceneClip[]> {
  const cards = new Map<SceneKind, SceneClip[]>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'scene' || clip.disabled) continue;
      cards.set(clip.scene, [...(cards.get(clip.scene) ?? []), clip]);
    }
  }
  for (const list of cards.values()) list.sort((a, b) => a.start - b.start);
  return cards;
}

/** Whether an enabled song clip of `timeline` plays during any of `cards` (linked to it or not). */
function songUnder(timeline: Readonly<EditTimeline>, cards: readonly SceneClip[]): boolean {
  const rate = timeline.clockRate;
  return timeline.audio.some((track) =>
    track.clips.some(
      (clip) =>
        clip.kind === 'song' &&
        !clip.disabled &&
        cards.some(
          (card) =>
            clip.start < clipEnd(card, rate) - TIME_EPSILON &&
            clipEnd(clip, rate) > card.start + TIME_EPSILON,
        ),
    ),
  );
}

/**
 * `timeline` with what the rules of a layout preset give a time line that exists: every failure
 * effect on a track that is not locked in the rules' style, and the rules' mix (the faders of the gameplay audio and the cards'
 * music tracks, the stems of every game sound clip, the master bus).
 * No clip is moved, resized, added, removed, enabled or disabled, and no transition or fade is
 * touched. `timeline` itself is not changed.
 */
export function withFailureStyleAndMix(
  timeline: Readonly<EditTimeline>,
  rules: Readonly<Pick<TimelineRules, 'failure' | 'mix'>>,
): EditTimeline {
  const next = copyData({
    ...timeline,
    audio: withMix(timeline, rules.mix),
    master: { ...rules.mix.master },
  }) as EditTimeline;
  for (const track of next.video) {
    // A locked track is not touched, as an edit of its clips is refused.
    if (track.locked) continue;
    for (const clip of track.clips) if (clip.kind === 'fail') clip.style = rules.failure.style;
  }
  return next;
}

/**
 * The audio tracks of `timeline` mixed as `mix` says: the faders of the gameplay audio and the
 * cards' music tracks (those the time line has) and the stems of every game sound clip, on
 * whichever track it is (a copy of the rules' levels: each clip keeps its own afterwards).
 */
function withMix(
  timeline: Readonly<EditTimeline>,
  mix: Readonly<TimelineRules['mix']>,
): AudioTrack[] {
  const structure = structureTracks(timeline);
  return timeline.audio.map((track): AudioTrack => {
    // The stems are the clips' own, wherever the clip is; the faders are the structure tracks'.
    const mixed: AudioTrack = {
      ...track,
      clips: track.clips.map((clip) =>
        clip.kind === 'gameplayAudio' ? { ...clip, stems: { ...mix.gameplay.stems } } : clip,
      ),
    };
    if (track.id === structure.gameplayAudio) mixed.volumeDb = mix.gameplay.volumeDb;
    if (track.id === structure.cardMusic) mixed.volumeDb = mix.cardMusic.volumeDb;
    return mixed;
  });
}

/** The earliest game sound clip of the time line, on whichever audio track it is. */
function firstGameSound(timeline: Readonly<EditTimeline>): GameplayAudioClip | undefined {
  return timeline.audio
    .flatMap((track) => track.clips)
    .filter((clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio')
    .sort((a, b) => a.start - b.start)[0];
}

/**
 * The rules `timeline` comes to, for a play that `failed` or passed. What the time line can say
 * is the time line's; what it cannot say is `base`'s (the rules of the layout preset the look is
 * saved to or compared with), so that a time line laid out by some rules reads back as them:
 * - a card is on when the time line has an enabled card of its kind, and then as long as the
 *   earliest of them; a kind with none (deleted, or disabled) is off and keeps `base`'s length;
 * - the intro's transitions are those on the start of the first intro card and on the end of the
 *   last, a card that is switched off read as one that is on (`base`'s only when the time line has
 *   no intro card); its music is `preview` when an enabled song clip plays under an intro card
 *   that is on (`none` otherwise), `base`'s with both off;
 * - the results' transitions are read the same way, and its music (`continue` for a song under
 *   the card that is on) is `base`'s with the results off, and for a play that failed, which
 *   never has a song there by the rules;
 * - the failure effect's style, length and end transition are the earliest failure clip's,
 *   `base`'s without one (a play that passed);
 * - the mix is the faders of the gameplay audio and the cards' music tracks (`base`'s for a
 *   track the time line lacks), the stems of its earliest game sound clip (`base`'s without one)
 *   and the master bus.
 */
export function timelineRulesOf(
  timeline: Readonly<EditTimeline>,
  base: Readonly<TimelineRules>,
  failed: boolean,
): TimelineRules {
  const rules = copyData(base) as TimelineRules;
  const cards = cardsOn(timeline);
  const set = (scene: SceneKind, target: CardRule): void => {
    const card = cards.get(scene)?.[0];
    target.enabled = card !== undefined;
    // Edits keep times on the frame grid, whose arithmetic leaves a rounding error.
    if (card !== undefined) target.duration = Math.round(card.duration * 1e6) / 1e6;
  };
  set('playerCard', rules.intro.playerCard);
  set('beatmapCard', rules.intro.beatmapCard);
  set('results', rules.outro.results);
  const intro = INTRO_SCENES.flatMap((scene) => cards.get(scene) ?? []);
  if (intro.length > 0) rules.intro.music = songUnder(timeline, intro) ? 'preview' : 'none';
  const results = cards.get('results') ?? [];
  if (results.length > 0 && !failed) {
    rules.outro.music = songUnder(timeline, results) ? 'continue' : 'none';
  }
  const fail = timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'fail')
    .sort((a, b) => a.start - b.start)[0];
  if (fail !== undefined) {
    rules.failure.style = fail.style;
    rules.failure.effectMs = Math.round(fail.duration * 1e6) / 1e6;
  }
  const structure = structureTracks(timeline);
  const faderOf = (id: string | null, fallback: number): number =>
    timeline.audio.find((track) => track.id === id)?.volumeDb ?? fallback;
  rules.mix.gameplay.volumeDb = faderOf(structure.gameplayAudio, rules.mix.gameplay.volumeDb);
  rules.mix.cardMusic.volumeDb = faderOf(structure.cardMusic, rules.mix.cardMusic.volumeDb);
  const game = firstGameSound(timeline);
  if (game !== undefined) rules.mix.gameplay.stems = { ...game.stems };
  rules.mix.master = { ...timeline.master };
  // The transitions the user has on the cards and the failure effect travel with the rules.
  const edges = ruleTransitionsOf(timeline, base);
  rules.transitions = { intro: edges.intro, results: edges.results };
  rules.failure.out = edges.failureOut;
  return rules;
}

/**
 * `rules` with no card longer than rules keep (`CARD_RULE_LIMITS`; a card on a time line can be
 * as long as the video), and the kinds of the cards that were, in the order of a video.
 */
export function withCardsWithinRules(rules: Readonly<TimelineRules>): {
  rules: TimelineRules;
  shortened: SceneKind[];
} {
  const within = copyData(rules) as TimelineRules;
  const cards: [SceneKind, CardRule][] = [
    ['playerCard', within.intro.playerCard],
    ['beatmapCard', within.intro.beatmapCard],
    ['results', within.outro.results],
  ];
  const long = cards.filter(([, card]) => card.duration > CARD_RULE_LIMITS.max);
  for (const [, card] of long) card.duration = CARD_RULE_LIMITS.max;
  return { rules: within, shortened: long.map(([scene]) => scene) };
}
