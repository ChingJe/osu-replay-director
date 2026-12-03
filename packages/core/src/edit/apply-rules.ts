/**
 * Time line rules on an existing time line: `applyTimelineRules` brings the cards, the failure
 * effect and the music of the cards to what the rules say (the clips the user
 * cut stay as they are), and `timelineRulesOf` reads the rules a time line comes to, for keeping
 * them in a layout preset.
 */

import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { TIME_EPSILON, clipDuration, clipEnd, clipPlaces, fitFades } from './clips.ts';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  GameplayAudioClip,
  SceneClip,
  VideoClip,
} from './edit-timeline.ts';
import { editTimelineProblem } from './check-edit-timeline.ts';
import { linkOf } from './links.ts';
import { backgroundsOfCards } from './card-backgrounds.ts';
import { applyEdit } from './ops/apply-edit.ts';
import type { EditContext, EditResult, TimelineEdit } from './ops/timeline-edit.ts';
import type { CardRule, TimelineRules } from './rules.ts';
import { timelineAssets } from './media-assets.ts';
import {
  cardSongFades,
  introEnds,
  ruleTransitionsOf,
  setRuleTransitions,
} from './rule-transitions.ts';
import { setPlaySide } from './play-side.ts';
import { settleTimelineTransitions } from './settle-transitions.ts';
import { structureTracks } from './structure-tracks.ts';

/** The rule of the card of scene `scene`; null for a scene the rules do not give a card. */
function cardRule(rules: Readonly<TimelineRules>, scene: SceneKind): CardRule | null {
  switch (scene) {
    case 'playerCard':
      return rules.intro.playerCard;
    case 'beatmapCard':
      return rules.intro.beatmapCard;
    case 'results':
      return rules.outro.results;
    default:
      return null;
  }
}

/** The scene clips of the time line, by scene (the first of each kind). */
function sceneClips(timeline: Readonly<EditTimeline>): Map<SceneKind, SceneClip> {
  const clips = new Map<SceneKind, SceneClip>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'scene' && !clips.has(clip.scene)) clips.set(clip.scene, clip);
    }
  }
  return clips;
}

/** The song clip linked to the video clip `video`, if any. */
function songOf(timeline: Readonly<EditTimeline>, video: string): string | null {
  const places = clipPlaces(timeline);
  for (const id of linkOf(timeline, video)?.clips ?? []) {
    const place = places.get(id);
    if (place?.kind === 'audio' && place.clip.kind === 'song') return place.clip.id;
  }
  return null;
}

/**
 * `timeline` with `delta` ms of time opened (or, negative, closed) at video time `at` on every
 * track that is not locked: a clip that starts at `at` or later moves by `delta`, and one that
 * starts before and ends at `at` or later (the card whose length changed, its background, its
 * song, a title over it) ends `delta` later. A clip whose length is its range of the replay only
 * moves. `timeline` itself is not changed.
 */
function rippleAt(timeline: Readonly<EditTimeline>, at: number, delta: number): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  const rate = result.clockRate;
  for (const track of [...result.video, ...result.audio]) {
    if (track.locked) continue;
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      const end = clipEnd(clip, rate);
      if (clip.start >= at - TIME_EPSILON) {
        clip.start += delta;
      } else if (end >= at - TIME_EPSILON && 'duration' in clip) {
        const { duration } = clip as { duration: number };
        (clip as { duration: number }).duration = duration + delta;
        fitFades(clip, clipDuration(clip, rate));
      }
    }
  }
  settleTimelineTransitions(result);
  return result;
}

/**
 * `timeline` with the cards, the failure effect and the music of the cards of `rules`: a card that exists gets the rule's length (the clips after it on its track move with
 * their partners) and is enabled or disabled (its music with it, when the rules give music);
 * the failure effect gets the style and length. Cards or effects the time line has no clip for
 * are not added. A disabled card keeps its place: its time stays blank. Refused as an edit is
 * when a clip is in the way, with the edit's reason.
 */
export function applyTimelineRules(
  timeline: Readonly<EditTimeline>,
  rules: Readonly<TimelineRules>,
  context: EditContext,
): EditResult {
  let current: EditTimeline = timeline as EditTimeline;
  const run = (edit: TimelineEdit): string | null => {
    const result = applyEdit(current, edit, context);
    if (!result.ok) return result.reason;
    current = result.timeline;
    return null;
  };
  /** Makes clip `id` last `duration` (video ms), opening or closing the time after it on every track. */
  const resize = (id: string, duration: number): string | null => {
    const place = clipPlaces(current).get(id);
    if (place?.kind !== 'video') return null;
    const end = place.clip.start + duration;
    const was = clipEnd(place.clip, current.clockRate);
    if (Math.abs(end - was) < context.frameMs / 2) return null;
    const rippled = rippleAt(current, was, end - was);
    const problem = editTimelineProblem(rippled, {
      looks: 'stored',
      assets: timelineAssets(rippled),
    });
    if (problem !== null) return `That would make the time line invalid: ${problem}`;
    current = rippled;
    return null;
  };

  // The cards in the order of the time line, so that the clips after each move in turn.
  const cards = [...sceneClips(current).values()].sort((a, b) => a.start - b.start);
  const pictures = backgroundsOfCards(timeline);
  for (const card of cards) {
    const rule = cardRule(rules, card.scene);
    if (rule === null) continue;
    const problem = resize(card.id, rule.duration);
    if (problem !== null) return { ok: false, reason: problem };
    const now = clipPlaces(current).get(card.id);
    if (now?.kind === 'video' && now.clip.disabled === rule.enabled) {
      // The card's background goes on and off with it.
      const picture = pictures.get(card.id);
      const toggled = run({
        op: 'setEnabled',
        clips: picture === undefined ? [card.id] : [card.id, picture],
        enabled: rule.enabled,
        alone: false,
      });
      if (toggled !== null) return { ok: false, reason: toggled };
    }
  }

  // The failure effect.
  const fail = [...current.video.flatMap((track) => track.clips)].find(
    (clip) => clip.kind === 'fail',
  );
  if (fail?.kind === 'fail') {
    if (fail.style !== rules.failure.style) {
      const styled = run({
        op: 'setClip',
        clip: fail.id,
        patch: { style: rules.failure.style },
        alone: false,
      });
      if (styled !== null) return { ok: false, reason: styled };
    }
    const problem = resize(fail.id, rules.failure.effectMs);
    if (problem !== null) return { ok: false, reason: problem };
  }

  // The music of the cards: on for the cards that are on, when the rules give music.
  for (const card of sceneClips(current).values()) {
    const song = songOf(current, card.id);
    if (song === null) continue;
    const intro = card.scene === 'playerCard' || card.scene === 'beatmapCard';
    const wanted =
      (intro && rules.intro.music === 'preview') ||
      (card.scene === 'results' && rules.outro.music === 'continue');
    const place = clipPlaces(current).get(song);
    const cardNow = clipPlaces(current).get(card.id);
    if (place?.kind !== 'audio' || cardNow?.kind !== 'video') continue;
    const enabled = wanted && !cardNow.clip.disabled;
    if (place.clip.disabled === enabled) {
      const toggled = run({ op: 'setEnabled', clips: [song], enabled, alone: true });
      if (toggled !== null) return { ok: false, reason: toggled };
    }
  }

  const next = copyData({
    ...current,
    audio: withMix(current, rules.mix),
    master: { ...rules.mix.master },
  }) as EditTimeline;
  // The transitions of the cards, and of the background that changes with them, are the rules'.
  setRuleTransitions(next, {
    intro: rules.transitions.intro,
    results: rules.transitions.results,
    failureOut: rules.failure.out,
  });
  setCardSongFades(next, rules);
  // The play's picture and sound follow the cards' transitions.
  setPlaySide(next, rules.transitions);
  return { ok: true, timeline: next, label: 'Apply timeline rules', history: true };
}

/** Gives each card's song the fades its card's transitions ask for, as a new time line has them. */
function setCardSongFades(
  timeline: EditTimeline,
  rules: Pick<TimelineRules, 'transitions' | 'outro'>,
): void {
  const ends = introEnds(timeline);
  const songs = new Map<string, SceneClip>();
  for (const card of sceneClips(timeline).values()) {
    const song = songOf(timeline, card.id);
    if (song !== null) songs.set(song, card);
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      const card = songs.get(clip.id);
      if (card === undefined || clip.kind !== 'song') continue;
      Object.assign(
        clip,
        cardSongFades(
          card.scene,
          { first: ends?.first.clip.id === card.id, last: ends?.last.clip.id === card.id },
          rules.transitions,
          rules.outro.music,
        ),
      );
      fitFades(clip, clipDuration(clip, timeline.clockRate));
    }
  }
}

/**
 * The audio tracks of `timeline` mixed as `mix` says: the faders of the gameplay audio and the
 * cards' music tracks (those the time line has) and the stems of the game sound clips on the
 * gameplay audio track (a copy of the rules' levels: each clip keeps its own afterwards).
 */
function withMix(
  timeline: Readonly<EditTimeline>,
  mix: Readonly<TimelineRules['mix']>,
): AudioTrack[] {
  const structure = structureTracks(timeline);
  return timeline.audio.map((track): AudioTrack => {
    if (track.id === structure.gameplayAudio) {
      return {
        ...track,
        volumeDb: mix.gameplay.volumeDb,
        clips: track.clips.map((clip) =>
          clip.kind === 'gameplayAudio' ? { ...clip, stems: { ...mix.gameplay.stems } } : clip,
        ),
      };
    }
    if (track.id === structure.cardMusic) return { ...track, volumeDb: mix.cardMusic.volumeDb };
    return track;
  });
}

/**
 * The first game sound clip of the time line by start: the one of the gameplay audio track
 * when it has any, else any other track's.
 */
function firstGameSound(
  timeline: Readonly<EditTimeline>,
  structureTrack: string | null,
): GameplayAudioClip | undefined {
  const first = (tracks: readonly Readonly<AudioTrack>[]): GameplayAudioClip | undefined =>
    tracks
      .flatMap((track) => track.clips)
      .filter((clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio')
      .sort((a, b) => a.start - b.start)[0];
  return (
    first(timeline.audio.filter((track) => track.id === structureTrack)) ?? first(timeline.audio)
  );
}

/**
 * The rules `timeline` comes to: each card's switch and length, the failure effect's style and
 * length and the music of the cards. What the time line has no clip for
 * (a card a play without a failure never had) is `base`'s. The mix is the time line's own: the faders of the gameplay audio and the cards' music
 * tracks (`base`'s for a track the time line lacks), the stems of its first game sound clip
 * (`base`'s without one) and the master bus.
 */
export function timelineRulesOf(
  timeline: Readonly<EditTimeline>,
  base: Readonly<TimelineRules>,
): TimelineRules {
  const rules = copyData(base) as TimelineRules;
  const cards = sceneClips(timeline);
  const set = (scene: SceneKind, target: CardRule): void => {
    const card = cards.get(scene);
    if (card === undefined) return;
    target.enabled = !card.disabled;
    // Edits keep times on the frame grid, whose arithmetic leaves a rounding error.
    target.duration = Math.round(card.duration * 1e6) / 1e6;
  };
  set('playerCard', rules.intro.playerCard);
  set('beatmapCard', rules.intro.beatmapCard);
  set('results', rules.outro.results);
  const fail = timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'fail');
  if (fail?.kind === 'fail') {
    rules.failure.style = fail.style;
    rules.failure.effectMs = Math.round(fail.duration * 1e6) / 1e6;
  }
  // The music of a card that is off says nothing (its song goes off with it).
  const musicOn = (scene: SceneKind): boolean | null => {
    const card = cards.get(scene);
    const song = card === undefined || card.disabled ? null : songOf(timeline, card.id);
    if (song === null) return null;
    const place = clipPlaces(timeline).get(song);
    return place?.kind === 'audio' ? !place.clip.disabled : null;
  };
  const intro = musicOn('playerCard') ?? musicOn('beatmapCard');
  if (intro !== null) rules.intro.music = intro ? 'preview' : 'none';
  const outro = musicOn('results');
  if (outro !== null) rules.outro.music = outro ? 'continue' : 'none';
  const structure = structureTracks(timeline);
  const faderOf = (id: string | null, fallback: number): number =>
    timeline.audio.find((track) => track.id === id)?.volumeDb ?? fallback;
  rules.mix.gameplay.volumeDb = faderOf(structure.gameplayAudio, rules.mix.gameplay.volumeDb);
  rules.mix.cardMusic.volumeDb = faderOf(structure.cardMusic, rules.mix.cardMusic.volumeDb);
  const game = firstGameSound(timeline, structure.gameplayAudio);
  if (game !== undefined) rules.mix.gameplay.stems = { ...game.stems };
  rules.mix.master = { ...timeline.master };
  // The transitions the user has on the cards and the failure effect travel with the rules.
  const edges = ruleTransitionsOf(timeline, base);
  rules.transitions = { intro: edges.intro, results: edges.results };
  rules.failure.out = edges.failureOut;
  return rules;
}
