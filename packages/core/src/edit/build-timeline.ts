/**
 * A new project's time line, laid out from a play, the time line rules and the layout
 * (`buildEditTimeline`): the main track with the cards, the play and the failure; a track for each
 * shown element over the clips of its scenes, in folders by category; the gameplay audio, the
 * cards' music and the video elements' sounds; and the links between each picture and its sound.
 */

import { copyData } from '../field-checks.ts';
import type { VideoLayout } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  GameplayAudioClip,
  Group,
  Link,
  MediaAudioClip,
  SongClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import {
  AUDIO_DEFAULTS,
  CATEGORY_GROUPS,
  CLIP_DEFAULTS,
  audioTrack,
  elementCategory,
  elementClips,
  hasSound,
  restingTransform,
  videoTrack,
} from './element-tracks.ts';
import type { ElementCategory } from './element-tracks.ts';
import { fixed } from './keyframes.ts';
import { fitTransition, joinKind } from './join-kind.ts';
import { clipOrigin } from './links.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import type { CardRule, TimelineMixRules, TimelineRules } from './rules.ts';
import { withLayoutPresetTracks } from './layout-preset-place.ts';
import type { LayoutPresetTracks } from './layout-preset-tracks.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';

export interface BuildInput {
  rules: Readonly<TimelineRules>;
  /** The look's layout: which elements show, in which scenes, where. */
  layout: Readonly<VideoLayout>;
  /**
   * A layout preset's tracks, laid out instead of the elements' default tracks (the elements
   * without a saved clip still get theirs); null for none.
   */
  tracks: Readonly<LayoutPresetTracks> | null;
  facts: Readonly<PlayFacts>;
}

/**
 * The main track's clips: the enabled intro cards, the whole play, then for a failed play the
 * failure effect, the failure card (when on) and the results (only when continuing to the outro),
 * otherwise the results; each where the one before ends.
 */
function mainClips(
  rules: Readonly<TimelineRules>,
  layout: Readonly<VideoLayout>,
  facts: Readonly<PlayFacts>,
) {
  const { play } = facts;
  const rate = play.clockRate;
  const clips: VideoClip[] = [];
  let at = 0;
  const card = (id: string, scene: SceneKind, rule: Readonly<CardRule>): void => {
    if (!rule.enabled) return;
    const transform = restingTransform(null, 0, 1);
    clips.push({
      id,
      kind: 'scene',
      start: at,
      ...CLIP_DEFAULTS,
      scene,
      duration: rule.duration,
      inPoint: 0,
      transitionIn: null,
      transform,
    });
    at += rule.duration;
  };
  card('player-card', 'playerCard', rules.intro.playerCard);
  card('beatmap-card', 'beatmapCard', rules.intro.beatmapCard);
  const playfield = layout.elements.find((element) => element.type === 'playfield');
  const inPoint = play.start;
  const outPoint = playEnd(play);
  clips.push({
    id: 'gameplay-1',
    kind: 'gameplay',
    start: at,
    ...CLIP_DEFAULTS,
    inPoint,
    outPoint,
    transitionIn: null,
    followsPlay: { start: true, end: true },
    transform: restingTransform(
      playfield?.rect ?? null,
      playfield?.rotation ?? 0,
      playfield?.opacity ?? 1,
    ),
  });
  at += (outPoint - inPoint) / rate;
  const failed = play.failTime !== null;
  if (failed) {
    const { style, effectMs } = rules.failure;
    const transform = restingTransform(null, 0, 1);
    clips.push({
      id: 'fail',
      kind: 'fail',
      start: at,
      ...CLIP_DEFAULTS,
      style,
      duration: effectMs,
      transform,
    });
    at += effectMs;
    card('fail-card', 'failCard', rules.failure.card);
  }
  if (!failed || rules.failure.continueToOutro) card('results', 'results', rules.outro.results);
  // The clips touch, so every card join (the plays are one clip) starts with the rules' transition.
  for (let index = 1; index < clips.length; index++) {
    const join = joinKind(clips[index - 1]!, clips[index]!);
    const clip = clips[index]!;
    if (join === null || (clip.kind !== 'scene' && clip.kind !== 'gameplay')) continue;
    clip.transitionIn = copyData(fitTransition(rules.cardTransition, join) ?? { kind: 'cut' });
  }
  return clips;
}

function gameplayAudio(
  id: string,
  start: number,
  part: { part: 'play'; inPoint: number; outPoint: number } | { part: 'fail'; duration: number },
  stems: Readonly<TimelineMixRules['gameplay']['stems']>,
): GameplayAudioClip {
  return {
    id,
    kind: 'gameplayAudio',
    start,
    ...AUDIO_DEFAULTS,
    volume: [],
    stems: { ...stems },
    ...part,
  };
}

/**
 * The time line of a new project. The main track ("Main", V1 unless elements are drawn under the
 * playfield) holds the enabled intro cards, the whole play (both edges following the play), and
 * for a failed play the failure effect, then the failure card and results as the rules say. Each
 * shown element other than the playfield gets a track named after it (elements before the
 * playfield in the layout under the main track, the others over it, in the layout's order) with a
 * clip over each run of main clips of its scenes, following the main track. Element tracks over
 * the main track are put in a folder per category (`elementCategory`) when the category has two
 * tracks or more ("Skin HUD" and "Widgets" collapsed, "Overlays" open); a folder's tracks are
 * brought together at the place of its first one.
 *
 * Audio: "Gameplay audio" with the play's sound and the failure's, "Card music" with a song clip
 * per card that has music (the intro cards continue one preview, the results play on at the play's
 * rate), then a track per video element whose sound is mixed in. Every picture is linked to its
 * sound, in sync.
 *
 * With layout preset tracks (`input.tracks`), the main track and the sound of the play and the cards are
 * laid out as above and the element tracks, their folders, clips and links are the layout preset's
 * (see `layLayoutPresetTracks`); a shown element the layout preset has no clip of gets its default track.
 *
 * Throws a `RangeError` for play facts that cannot make a time line (no play to show), and for
 * layout preset tracks that do not make a valid one.
 *
 * `report`, when given, is filled in with what laying the layout preset's tracks could not do as the
 * layout preset has it: how many clips are disabled for want of a place, and how many were left out.
 */
export function buildEditTimeline(
  input: BuildInput,
  report?: { unplaced: number; dropped: number },
): EditTimeline {
  const { rules, layout, facts } = input;
  const { mix } = rules;
  const { play } = facts;
  const rate = play.clockRate;
  if (!(rate > 0) || !Number.isFinite(rate))
    throw new RangeError('The clock rate must be positive');
  if (!(playEnd(play) - play.start >= MIN_SEGMENT_MS)) {
    throw new RangeError(`The play must last at least ${MIN_SEGMENT_MS} ms`);
  }
  const main = mainClips(rules, layout, facts);
  const links: Link[] = [];
  const link = (video: VideoClip, audio: AudioClip): void => {
    const sync = clipOrigin(video, rate) - clipOrigin(audio, rate);
    links.push({
      id: `link-${video.id}`,
      video: video.id,
      audio: audio.id,
      sync,
      fadesLinked: true,
    });
  };

  const below: VideoTrack[] = [];
  const above: { track: VideoTrack; category: ElementCategory }[] = [];
  const elementSounds: AudioTrack[] = [];
  const playfieldAt = layout.elements.findIndex((element) => element.type === 'playfield');
  // A layout preset's tracks come in place of the elements' own (see below).
  const own = input.tracks === null ? layout.elements : [];
  own.forEach((element, index) => {
    if (!element.visible || element.type === 'playfield') return;
    const key = `element-${index + 1}`;
    const appears = facts.appears[element.type];
    const clips = elementClips(element, key, main, rate, STRUCTURE_IDS.main, appears);
    // An element the play never shows has no track.
    if (appears !== undefined && clips.length === 0) return;
    const name = element.name ?? ELEMENT_TYPE_INFO[element.type].name;
    const track = videoTrack(key, name, clips);
    if (index < playfieldAt) below.push(track);
    else above.push({ track, category: elementCategory(element) });
    if (!hasSound(element)) return;
    const sounds = clips.map((clip, n): MediaAudioClip => {
      const sound: MediaAudioClip = {
        id: `${key}-audio-${n + 1}`,
        kind: 'media',
        start: clip.start,
        ...AUDIO_DEFAULTS,
        volume: [],
        source: { kind: 'element', elementId: element.id },
        inPoint: clip.media.inPoint,
        duration: clip.duration,
        loop: element.options.loop !== false,
      };
      link(clip, sound);
      return sound;
    });
    elementSounds.push(audioTrack(`${key}-audio`, name, sounds));
  });

  const { tracks: over, groups } = foldered(above);
  const gameplaySounds: AudioClip[] = [];
  const music: SongClip[] = [];
  // osu! files write -1 (any negative) for "no preview point", as `null` does.
  let preview =
    facts.previewTime !== null && facts.previewTime >= 0
      ? facts.previewTime
      : 0.4 * facts.songLength;
  let stoppedAt = play.start;
  for (const clip of main) {
    if (clip.kind === 'gameplay') {
      const { inPoint, outPoint } = clip;
      const sound = gameplayAudio(
        'gameplay-audio-1',
        clip.start,
        { part: 'play', inPoint, outPoint },
        mix.gameplay.stems,
      );
      gameplaySounds.push(sound);
      link(clip, sound);
      stoppedAt = outPoint;
    } else if (clip.kind === 'fail') {
      const sound = gameplayAudio(
        'fail-audio',
        clip.start,
        { part: 'fail', duration: clip.duration },
        mix.gameplay.stems,
      );
      gameplaySounds.push(sound);
      link(clip, sound);
    } else if (clip.kind === 'scene') {
      const intro = clip.scene === 'playerCard' || clip.scene === 'beatmapCard';
      let sound: SongClip | null = null;
      if (intro && rules.intro.music === 'preview') {
        sound = song(`${clip.id}-music`, clip.start, preview, clip.duration, 'normal');
        preview += clip.duration;
      } else if (clip.scene === 'results' && rules.outro.music === 'continue') {
        const from = Math.max(0, stoppedAt);
        sound = song(`${clip.id}-music`, clip.start, from, clip.duration, 'play');
      }
      if (sound !== null) {
        music.push(sound);
        link(clip, sound);
      }
    }
  }
  links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const built: EditTimeline = {
    clockRate: rate,
    video: [...below, videoTrack(STRUCTURE_IDS.main, 'Main', main), ...over],
    audio: [
      audioTrack(
        STRUCTURE_IDS.gameplayAudio,
        'Gameplay audio',
        gameplaySounds,
        mix.gameplay.volumeDb,
      ),
      audioTrack(STRUCTURE_IDS.cardMusic, 'Card music', music, mix.cardMusic.volumeDb),
      ...elementSounds,
    ],
    groups,
    links,
    hudContinuity: rules.hudContinuity,
    master: { ...mix.master },
  };
  if (input.tracks === null) return built;
  const laid = withLayoutPresetTracks(built, input.tracks, layout, facts.appears);
  if (report !== undefined) {
    report.unplaced = laid.unplaced;
    report.dropped = laid.dropped;
  }
  return laid.timeline;
}

function song(
  id: string,
  start: number,
  inPoint: number,
  duration: number,
  speed: SongClip['speed'],
): SongClip {
  return { id, kind: 'song', start, ...AUDIO_DEFAULTS, volume: [], inPoint, duration, speed };
}

/**
 * The element tracks over the main track in their order, those of a category with two tracks or
 * more brought together at the place of the category's first track and put in its folder.
 */
function foldered(above: readonly { track: VideoTrack; category: ElementCategory }[]): {
  tracks: VideoTrack[];
  groups: Group[];
} {
  const counts = new Map<ElementCategory, number>();
  for (const { category } of above) counts.set(category, (counts.get(category) ?? 0) + 1);
  const tracks: VideoTrack[] = [];
  const groups: Group[] = [];
  const placed = new Set<ElementCategory>();
  for (const { track, category } of above) {
    if ((counts.get(category) ?? 0) < 2) {
      tracks.push(track);
      continue;
    }
    if (placed.has(category)) continue;
    placed.add(category);
    const group = CATEGORY_GROUPS[category];
    for (const member of above) {
      if (member.category === category) tracks.push({ ...member.track, group: group.id });
    }
    groups.push({
      id: group.id,
      kind: 'video',
      name: group.name,
      collapsed: group.collapsed,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      adjust: {
        pivot: null,
        opacity: fixed(1),
        position: fixed([0, 0]),
        scale: fixed(1),
        rotation: fixed(0),
      },
    });
  }
  return { tracks, groups };
}
