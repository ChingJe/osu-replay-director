/**
 * A new project's time line, laid out from a play, the time line rules and the layout
 * (`buildEditTimeline`): the main track with the cards, the play and the failure; a track for each
 * shown element over the clips of its scenes, in folders by category; the gameplay audio, the
 * cards' music and the video elements' sounds; and the links between each picture and its sound.
 */

import type { PlacedElement, VideoLayout } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { resolveStyle } from '../styles/registry.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  AudioTrack,
  ClipTransform,
  EditTimeline,
  ElementClip,
  GameplayAudioClip,
  Group,
  Link,
  MediaAudioClip,
  SongClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { fixed } from './keyframes.ts';
import { NAME_LIMITS } from './limits.ts';
import { clipOrigin } from './links.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import type { CardRule, TimelineRules } from './rules.ts';
import type { ProfileTracks } from '../profile/profile-tracks.ts';

/** The ids of the structure every new time line has. */
export const STRUCTURE_IDS = Object.freeze({
  main: 'main',
  gameplayAudio: 'gameplay-audio',
  cardMusic: 'card-music',
});

/**
 * The folders a new time line puts element tracks in, by category: the skin's HUD (elements drawn
 * in a style of the skin), the application's widgets, and what the user adds (text, pictures,
 * videos, logos).
 */
export const ELEMENT_CATEGORIES = ['skinHud', 'widgets', 'overlays'] as const;
export type ElementCategory = (typeof ELEMENT_CATEGORIES)[number];

const CATEGORY_GROUPS: Readonly<
  Record<ElementCategory, { id: string; name: string; collapsed: boolean }>
> = {
  skinHud: { id: 'skin-hud', name: 'Skin HUD', collapsed: true },
  widgets: { id: 'widgets', name: 'Widgets', collapsed: true },
  overlays: { id: 'overlays', name: 'Overlays', collapsed: false },
};

/** An element's category: `overlays` for the kinds the user adds, `skinHud` when its style draws the skin's, else `widgets`. */
export function elementCategory(element: Readonly<PlacedElement>): ElementCategory {
  if (ELEMENT_TYPE_INFO[element.type].group === 'custom') return 'overlays';
  const { style } = resolveStyle(BUILTIN_STYLES, element.type, element.styleId);
  return style?.needs.includes('skin') === true ? 'skinHud' : 'widgets';
}

export interface BuildInput {
  rules: Readonly<TimelineRules>;
  /** The look's layout: which elements show, in which scenes, where. */
  layout: Readonly<VideoLayout>;
  /**
   * A style profile's tracks, laid out instead of the elements' default tracks; null for none.
   * (Applying them comes with the profiles of the new model; until then only null is accepted.)
   */
  tracks: Readonly<ProfileTracks> | null;
  facts: Readonly<PlayFacts>;
}

/** A transform at rest in `rect`, turned and faded as given. */
function restingTransform(
  rect: PlacedElement['rect'],
  rotation: number,
  opacity: number,
): ClipTransform {
  return {
    rect: rect === null ? null : { ...rect },
    position: fixed([0, 0]),
    scale: fixed(1),
    rotation: fixed(rotation),
    opacity: fixed(opacity),
    crop: fixed([0, 0, 0, 0]),
  };
}

const AUDIO_DEFAULTS = Object.freeze({
  disabled: false,
  name: null,
  gainDb: 0,
  fadeInMs: 0,
  fadeOutMs: 0,
});

function trackName(name: string): string {
  return name.slice(0, NAME_LIMITS.track);
}

function videoTrack(id: string, name: string, clips: VideoClip[]): VideoTrack {
  const shared = { id, name: trackName(name), group: null, locked: false };
  return { ...shared, kind: 'video', hidden: false, disabled: false, priority: null, clips };
}

function audioTrack(id: string, name: string, clips: AudioClip[]): AudioTrack {
  const shared = { id, name: trackName(name), group: null, locked: false };
  return { ...shared, kind: 'audio', muted: false, volumeDb: 0, clips };
}

/** The scene of the video a main clip shows, for the elements' `scenes`; null for a failure effect. */
function sceneOf(clip: Readonly<VideoClip>): PlacedElement['scenes'][number] | null {
  if (clip.kind === 'gameplay') return 'gameplay';
  if (clip.kind === 'scene') return clip.scene;
  return null;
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
      disabled: false,
      name: null,
      scene,
      duration: rule.duration,
      inPoint: 0,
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
    disabled: false,
    name: null,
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
      disabled: false,
      name: null,
      style,
      duration: effectMs,
      transform,
    });
    at += effectMs;
    card('fail-card', 'failCard', rules.failure.card);
  }
  if (!failed || rules.failure.continueToOutro) card('results', 'results', rules.outro.results);
  return clips;
}

/** The video clips an element shows in: one over each run of touching main clips of its scenes. */
function elementClips(
  element: Readonly<PlacedElement>,
  key: string,
  main: readonly VideoClip[],
  rate: number,
): ElementClip[] {
  const runs: { start: number; end: number }[] = [];
  for (const clip of main) {
    const scene = sceneOf(clip);
    if (scene === null || !element.scenes.includes(scene)) continue;
    const end = clipEnd(clip, rate);
    const last = runs[runs.length - 1];
    if (last !== undefined && Math.abs(last.end - clip.start) <= TIME_EPSILON) last.end = end;
    else runs.push({ start: clip.start, end });
  }
  return runs.map((run, index) => ({
    id: `${key}-${index + 1}`,
    kind: 'element',
    start: run.start,
    disabled: false,
    name: null,
    elementId: element.id,
    duration: run.end - run.start,
    follows: STRUCTURE_IDS.main,
    media: { inPoint: 0 },
    transform: restingTransform(element.rect, element.rotation, element.opacity),
  }));
}

/** Whether a video element mixes its sound in (its `audio` option). */
function hasSound(element: Readonly<PlacedElement>): boolean {
  return element.type === 'video' && element.options.audio === 'mix';
}

function gameplayAudio(
  id: string,
  start: number,
  part: { part: 'play'; inPoint: number; outPoint: number } | { part: 'fail'; duration: number },
): GameplayAudioClip {
  const stems = { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 };
  return { id, kind: 'gameplayAudio', start, ...AUDIO_DEFAULTS, volume: [], stems, ...part };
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
 * Throws a `RangeError` for play facts that cannot make a time line (no play to show) and for
 * profile tracks (not applied yet).
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function buildEditTimeline(input: BuildInput): EditTimeline {
  const { rules, layout, facts } = input;
  if (input.tracks !== null) throw new RangeError('Profile tracks are not applied yet');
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
    links.push({ id: `link-${video.id}`, video: video.id, audio: audio.id, sync });
  };

  const below: VideoTrack[] = [];
  const above: { track: VideoTrack; category: ElementCategory }[] = [];
  const elementSounds: AudioTrack[] = [];
  const playfieldAt = layout.elements.findIndex((element) => element.type === 'playfield');
  layout.elements.forEach((element, index) => {
    if (!element.visible || element.type === 'playfield') return;
    const key = `element-${index + 1}`;
    const clips = elementClips(element, key, main, rate);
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
      const sound = gameplayAudio('gameplay-audio-1', clip.start, {
        part: 'play',
        inPoint,
        outPoint,
      });
      gameplaySounds.push(sound);
      link(clip, sound);
      stoppedAt = outPoint;
    } else if (clip.kind === 'fail') {
      const sound = gameplayAudio('fail-audio', clip.start, {
        part: 'fail',
        duration: clip.duration,
      });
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
  return {
    clockRate: rate,
    video: [...below, videoTrack(STRUCTURE_IDS.main, 'Main', main), ...over],
    audio: [
      audioTrack(STRUCTURE_IDS.gameplayAudio, 'Gameplay audio', gameplaySounds),
      audioTrack(STRUCTURE_IDS.cardMusic, 'Card music', music),
      ...elementSounds,
    ],
    groups,
    links,
    hudContinuity: rules.hudContinuity,
  };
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
