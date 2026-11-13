/**
 * A new project's time line, laid out from a play, the time line rules and the layout
 * (`buildEditTimeline`): the background track with one clip of the beatmap's picture under each
 * scene; the main track with the cards, the play and the failure; a track for each
 * shown element over the clips of its scenes, in folders by category; the gameplay audio, the
 * cards' music and the video elements' sounds; and the links between each picture and its sound.
 */

import type { VideoLayout } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type {
  AudioClip,
  AudioTrack,
  BackgroundClip,
  EditTimeline,
  GameplayAudioClip,
  Link,
  MediaAudioClip,
  SongClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import {
  AUDIO_DEFAULTS,
  CLIP_DEFAULTS,
  audioTrack,
  elementCategory,
  elementClips,
  foldered,
  hasSound,
  restingTransform,
  videoTrack,
} from './element-tracks.ts';
import type { ElementCategory } from './element-tracks.ts';
import { clipEnd } from './clips.ts';
import { clipOrigin } from './links.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import type { CardRule, TimelineMixRules, TimelineRules } from './rules.ts';
import { withLayoutPresetTracks } from './preset-tracks-place.ts';
import type { LayoutPresetTracks } from './preset-tracks.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';

/**
 * How a background clip starts out: how dark (0–1), how blurred (reference pixels), and the colour
 * it draws when the beatmap has no picture (null: nothing).
 */
export interface BackgroundLook {
  dim: number;
  blur: number;
  colour: string | null;
}

/**
 * What the background clips of a new time line start with: under the gameplay (the play's
 * background dimming and no blur) and under each kind of card (what its template gives).
 */
export interface BackgroundDefaults {
  gameplay: BackgroundLook;
  cards: Record<SceneKind, BackgroundLook>;
}

/** The background of a new time line when the caller gives none: the player's usual dimming and the built-in cards' blur. */
export const DEFAULT_BACKGROUNDS: Readonly<BackgroundDefaults> = Object.freeze({
  gameplay: Object.freeze({ dim: 0.7, blur: 0, colour: null }),
  cards: Object.freeze({
    playerCard: Object.freeze({ dim: 0.7, blur: 28, colour: '#0c1220' }),
    beatmapCard: Object.freeze({ dim: 0.7, blur: 28, colour: '#0c1220' }),
    results: Object.freeze({ dim: 0.7, blur: 28, colour: '#0c1220' }),
  }),
});

/**
 * How long the music of the card that leads into the play falls, and the music of the results
 * rises, in ms: the time a card used to fade in or out of the play. A new time line has these
 * as the songs' own fades, as the music is not tied to the picture.
 */
const SONG_FADE_MS = 800;

export interface BuildInput {
  rules: Readonly<TimelineRules>;
  /** The background clips' starting look; the defaults when left out. */
  backgrounds?: Readonly<BackgroundDefaults>;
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
 * failure effect, and the results (when on); each where the one before ends.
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
    id: 'playfield-1',
    kind: 'playfield',
    start: at,
    ...CLIP_DEFAULTS,
    inPoint,
    outPoint,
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
  }
  card('results', 'results', rules.outro.results);
  return clips;
}

/**
 * The background track's clips: one under each scene, from where the scene starts to where it
 * ends (the gameplay's, to the end of the failure effect when there is one).
 */
function backgroundClips(
  main: readonly VideoClip[],
  looks: Readonly<BackgroundDefaults>,
  rate: number,
): BackgroundClip[] {
  const clips: BackgroundClip[] = [];
  const add = (id: string, start: number, duration: number, look: Readonly<BackgroundLook>) => {
    clips.push({
      id,
      kind: 'background',
      start,
      ...CLIP_DEFAULTS,
      duration,
      dim: look.dim,
      blur: look.blur,
      colour: look.colour,
      transform: restingTransform(null, 0, 1),
    });
  };
  for (const clip of main) {
    if (clip.kind === 'scene') {
      add(`background-${clip.id}`, clip.start, clip.duration, looks.cards[clip.scene]);
    } else if (clip.kind === 'playfield') {
      const failure = main.find((other) => other.kind === 'fail');
      const end = failure === undefined ? clipEnd(clip, rate) : clipEnd(failure, rate);
      add('background-gameplay', clip.start, end - clip.start, looks.gameplay);
    }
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
 * for a failed play the failure effect, then the results when the rules have them. Each
 * shown element other than the playfield gets a track named after it (elements before the
 * playfield in the layout under the main track, the others over it, in the layout's order) with a
 * clip over each run of main clips of its scenes, following the main track. Element tracks over
 * the main track are put in a folder per category (`elementCategory`) when the category has two
 * tracks or more ("Skin HUD" and "Widgets" collapsed, "Overlays" open); a folder's tracks are
 * brought together at the place of its first one.
 *
 * Audio: "Gameplay audio" with the play's sound and the failure's, "Card music" with a song clip
 * per card that has music (the intro cards continue one preview, the results of a passed play
 * play on at the play's rate; those of a failed play have none), then a track per video element
 * whose sound is mixed in. Every picture is linked to its sound, in sync.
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
    const clips = elementClips(element, key, main, rate, appears);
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
  const failed = play.failTime !== null;
  for (const [at, clip] of main.entries()) {
    if (clip.kind === 'playfield') {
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
        // The card that leads into the play lets its song fall, as it did when the cards faded
        // into the play.
        if (main[at + 1]?.kind !== 'scene') {
          sound.fadeOutMs = Math.min(SONG_FADE_MS, clip.duration);
        }
      } else if (clip.scene === 'results' && rules.outro.music === 'continue' && !failed) {
        const from = Math.max(0, stoppedAt);
        sound = song(`${clip.id}-music`, clip.start, from, clip.duration, 'play');
        sound.fadeInMs = Math.min(SONG_FADE_MS, clip.duration);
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
    playExtent: { start: play.start, end: playEnd(play) },
    video: [
      videoTrack(
        STRUCTURE_IDS.background,
        'Background',
        backgroundClips(main, input.backgrounds ?? DEFAULT_BACKGROUNDS, rate),
      ),
      ...below,
      videoTrack(STRUCTURE_IDS.main, 'Main', main),
      ...over,
    ],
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
