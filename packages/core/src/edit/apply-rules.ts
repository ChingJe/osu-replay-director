/**
 * Time line rules on an existing time line: `applyTimelineRules` brings the cards, the failure
 * effect, the music of the cards and the HUD across cuts to what the rules say (the clips the user
 * cut stay as they are), and `timelineRulesOf` reads the rules a time line comes to, for keeping
 * them in a layout preset.
 */

import { copyData } from '../field-checks.ts';
import type { VideoLayout } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { TIME_EPSILON, clipEnd, clipPlaces } from './clips.ts';
import type {
  AudioTrack,
  EditTimeline,
  GameplayAudioClip,
  SceneClip,
  Transition,
} from './edit-timeline.ts';
import { joinKind } from './join-kind.ts';
import { applyEdit } from './ops/apply-edit.ts';
import type { EditContext, EditResult, TimelineEdit } from './ops/timeline-edit.ts';
import type { CardRule, TimelineRules } from './rules.ts';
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
    case 'failCard':
      return rules.failure.card;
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
  const link = timeline.links.find((entry) => entry.video === video);
  if (link === undefined) return null;
  const place = clipPlaces(timeline).get(link.audio);
  return place?.kind === 'audio' && place.clip.kind === 'song' ? place.clip.id : null;
}

/**
 * `timeline` with the cards, the failure effect, the music of the cards and the HUD across cuts of
 * `rules`: a card that exists gets the rule's length (the clips after it on its track move with
 * their partners) and is enabled or disabled (its music with it, when the rules give music);
 * the failure effect gets the style and length. Cards or effects the time line has no clip for
 * are not added. A disabled card keeps its place: its time stays blank. Refused as an edit is
 * when a clip is in the way, with the edit's reason.
 */
export function applyTimelineRules(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  rules: Readonly<TimelineRules>,
  context: EditContext,
): EditResult {
  let current: EditTimeline = timeline as EditTimeline;
  const run = (edit: TimelineEdit): string | null => {
    const result = applyEdit(current, layout, edit, context);
    if (!result.ok) return result.reason;
    current = result.timeline;
    return null;
  };
  /** Makes clip `id` last `duration` (video ms), closing or opening the time after it. */
  const resize = (id: string, duration: number): string | null => {
    const place = clipPlaces(current).get(id);
    if (place?.kind !== 'video') return null;
    const end = place.clip.start + duration;
    const was = clipEnd(place.clip, current.clockRate);
    if (Math.abs(end - was) < context.frameMs / 2) return null;
    const trimmed = run({
      op: 'trim',
      clips: [id],
      edge: 'end',
      to: end,
      push: true,
      alone: false,
    });
    if (trimmed !== null) return trimmed;
    if (end < was - TIME_EPSILON) {
      // What came after the card moves back by what it gave up (a gap that was already there
      // stays as long as it was).
      const after = place.track.clips
        .filter((clip) => clip.start >= was - TIME_EPSILON)
        .map((clip) => clip.id);
      if (after.length > 0) {
        return run({ op: 'move', clips: after, delta: end - was, alone: false });
      }
    }
    return null;
  };

  // The cards in the order of the time line, so that the clips after each move in turn.
  const cards = [...sceneClips(current).values()].sort((a, b) => a.start - b.start);
  for (const card of cards) {
    const rule = cardRule(rules, card.scene);
    if (rule === null) continue;
    const problem = resize(card.id, rule.duration);
    if (problem !== null) return { ok: false, reason: problem };
    const now = clipPlaces(current).get(card.id);
    if (now?.kind === 'video' && now.clip.disabled === rule.enabled) {
      const toggled = run({
        op: 'setEnabled',
        clips: [card.id],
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

  const next: EditTimeline = {
    ...current,
    hudContinuity: rules.hudContinuity,
    audio: withMix(current, rules.mix),
    master: { ...rules.mix.master },
  };
  return { ok: true, timeline: next, label: 'Apply timeline rules', history: true };
}

/**
 * The audio tracks of `timeline` mixed as `mix` says: the faders of the gameplay audio and the
 * cards' music tracks (those the time line has) and the stems of every game sound clip.
 */
function withMix(
  timeline: Readonly<EditTimeline>,
  mix: Readonly<TimelineRules['mix']>,
): AudioTrack[] {
  const structure = structureTracks(timeline);
  return timeline.audio.map((track): AudioTrack => {
    const clips = track.clips.map((clip) =>
      clip.kind === 'gameplayAudio' ? { ...clip, stems: { ...mix.gameplay.stems } } : clip,
    );
    let volumeDb = track.volumeDb;
    if (track.id === structure.gameplayAudio) volumeDb = mix.gameplay.volumeDb;
    else if (track.id === structure.cardMusic) volumeDb = mix.cardMusic.volumeDb;
    return { ...track, volumeDb, clips };
  });
}

/** The first game sound clip of the time line, by track then by start; undefined without one. */
function firstGameSound(timeline: Readonly<EditTimeline>): GameplayAudioClip | undefined {
  for (const track of timeline.audio) {
    for (const clip of track.clips) if (clip.kind === 'gameplayAudio') return clip;
  }
  return undefined;
}

/**
 * The transition of the first enabled join between a card and a play (or a failure effect) of the
 * time line: those with the card first, in the order of the time line, then those with the card
 * last. Null when there is none (joins between two cards say nothing: they are the card
 * transition made to fit).
 */
function firstCardJoin(timeline: Readonly<EditTimeline>): Transition | null {
  const found: Record<'left' | 'right', Transition | null> = { left: null, right: null };
  for (const track of timeline.video) {
    track.clips.forEach((clip, index) => {
      const before = track.clips[index - 1];
      if (before === undefined || clip.kind === 'element' || clip.kind === 'fail') return;
      if (clip.transitionIn === null || clip.disabled || before.disabled) return;
      const join = joinKind(before, clip);
      if (join?.kind !== 'card' || join.card === 'both') return;
      found[join.card] ??= clip.transitionIn;
    });
  }
  return found.left ?? found.right;
}

/**
 * The rules `timeline` comes to: each card's switch and length, the failure effect's style and
 * length, the music of the cards and the HUD across cuts. What the time line has no clip for
 * (a card a play without a failure never had) is `base`'s, as are the transitions new joins start
 * with. The mix is the time line's own: the faders of the gameplay audio and the cards' music
 * tracks (`base`'s for a track the time line lacks), the stems of its first game sound clip
 * (`base`'s without one) and the master bus. The card transition is that of the first join of a
 * card with a play in the time line (see `firstCardJoin`), `base`'s without one.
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
  set('failCard', rules.failure.card);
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
  rules.hudContinuity = timeline.hudContinuity;
  const joined = firstCardJoin(timeline);
  if (joined !== null) rules.cardTransition = copyData(joined);
  const structure = structureTracks(timeline);
  const faderOf = (id: string | null, fallback: number): number =>
    timeline.audio.find((track) => track.id === id)?.volumeDb ?? fallback;
  rules.mix.gameplay.volumeDb = faderOf(structure.gameplayAudio, rules.mix.gameplay.volumeDb);
  rules.mix.cardMusic.volumeDb = faderOf(structure.cardMusic, rules.mix.cardMusic.volumeDb);
  const game = firstGameSound(timeline);
  if (game !== undefined) rules.mix.gameplay.stems = { ...game.stems };
  rules.mix.master = { ...timeline.master };
  return rules;
}
