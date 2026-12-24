/**
 * A new project's time line, laid out from a play, the time line rules and a layout preset's
 * tracks (`buildEditTimeline`): the background track with one clip of the beatmap's picture under
 * each scene; the playfield track with the play and the failure; the cards track with the cards;
 * the gameplay audio and the cards' music; the links between each picture and its sound; and the
 * tracks of the layout preset (the element tracks, in folders by category) laid over them.
 */

import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type {
  AudioClip,
  BackgroundClip,
  EditTimeline,
  Link,
  SongClip,
  VideoClip,
} from './edit-timeline.ts';
import { audioTrack, videoTrack } from './element-tracks.ts';
import { clipEnd, fitFades } from './clips.ts';
import {
  backgroundClip,
  failClip,
  gameplayAudioClip,
  playfieldClip,
  previewPoint,
  sceneClip,
  songClip,
} from './media-clips.ts';
import { layBehind } from './card-backgrounds.ts';
import { setPlaySide } from './play-side.ts';
import { followPlayOnResults } from './replay.ts';
import { DEFAULT_PLAYFIELD_SEED } from './playfield-look.ts';
import type { PlayfieldSeed } from './playfield-look.ts';
import { cardSongFades, setRuleTransitions } from './rule-transitions.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import type { CardRule, TimelineRules } from './rules.ts';
import { layLayoutPresetTracks } from './preset-tracks-place.ts';
import { withSkinFallback } from './preset-tracks-skins.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import type { StyleRegistry } from '../styles/registry.ts';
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
 * background dimming and no blur) and under each kind of card (what its style gives).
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

export interface BuildInput {
  rules: Readonly<TimelineRules>;
  /** The look each card starts with (the project's look for new cards); every card gets its own copy. */
  cards: Readonly<Record<SceneKind, Readonly<SceneChoice>>>;
  /** The background clips' starting look; the defaults when left out. */
  backgrounds?: Readonly<BackgroundDefaults>;
  /**
   * The tracks laid over the structure: a layout preset's, or the default look's
   * (`defaultPresetTracks`).
   */
  tracks: Readonly<LayoutPresetTracks>;
  facts: Readonly<PlayFacts>;
  /** The shape of the video; absent: horizontal. */
  shape?: FrameShape;
  /**
   * What the play's picture and sound start with: how the playfield is drawn and whether the
   * game sound ignores the beatmap's hit sounds. Every clip gets its own copy. Absent: the
   * default skin and the cursor as it is (`DEFAULT_PLAYFIELD_SEED`).
   */
  seed?: Readonly<PlayfieldSeed>;
  /**
   * The styles the clips are drawn in, which say what draws a skin's images (a skin element
   * starts with the seed's skin unless the layout preset names its own). Absent: the application's
   * own.
   */
  styles?: StyleRegistry;
}

/**
 * The clips of the structure in the order of the video: the enabled intro cards, the whole play,
 * then for a failed play the failure effect, and the results (when on); each where the one before
 * ends. They are laid on two tracks: the cards on the cards track, the play and the failure on the
 * playfield track.
 */
function sequenceClips(
  { rules, cards, facts, shape }: Readonly<BuildInput>,
  seed: Readonly<PlayfieldSeed>,
) {
  const { play } = facts;
  const rate = play.clockRate;
  const clips: VideoClip[] = [];
  let at = 0;
  const card = (id: string, scene: SceneKind, rule: Readonly<CardRule>): void => {
    if (!rule.enabled) return;
    const made = sceneClip(scene, cards[scene], at, rule.duration);
    if (shape === 'vertical' && scene === 'results') made.finalTag = true;
    clips.push({ id, ...made });
    at += rule.duration;
  };
  card('player-card', 'playerCard', rules.intro.playerCard);
  card('beatmap-card', 'beatmapCard', rules.intro.beatmapCard);
  const inPoint = play.start;
  const outPoint = playEnd(play);
  clips.push({ id: 'playfield-1', ...playfieldClip(at, inPoint, outPoint, seed.look) });
  at += (outPoint - inPoint) / rate;
  const failed = play.failTime !== null;
  if (failed) {
    const { style, effectMs } = rules.failure;
    // The stamp is drawn with the theme of the results card that follows it.
    clips.push({ id: 'fail', ...failClip(at, style, effectMs, cards.results.theme, seed.look) });
    at += effectMs;
  }
  card('results', 'results', rules.outro.results);
  return clips;
}

export const cardMusicId = (sceneId: string): string => `${sceneId}-music`;

/** The id of the background clip under the scene clip `sceneId`. */
export function sceneBackgroundId(sceneId: string): string {
  return `background-${sceneId}`;
}

/**
 * The background track's clips: one under each scene, from where the scene starts to where it
 * ends (the gameplay's, to the end of the failure effect when there is one). What a scene does to
 * the picture under it goes to its clip.
 */
function backgroundClips(
  sequence: readonly VideoClip[],
  looks: Readonly<BackgroundDefaults>,
  { rate, shape }: { readonly rate: number; readonly shape: FrameShape },
): BackgroundClip[] {
  const clips: BackgroundClip[] = [];
  const add = (id: string, start: number, duration: number, look: Readonly<BackgroundLook>) => {
    const clip: BackgroundClip = { id, ...backgroundClip(start, duration, look) };
    clips.push(clip);
    return clip;
  };
  for (const clip of sequence) {
    if (clip.kind === 'scene') {
      const look = looks.cards[clip.scene];
      const own = add(sceneBackgroundId(clip.id), clip.start, clip.duration, look);
      layBehind(clip, { own, darkens: true, shape }, clip.behind, () => look);
    } else if (clip.kind === 'playfield') {
      const failure = sequence.find((other) => other.kind === 'fail');
      const end = failure === undefined ? clipEnd(clip, rate) : clipEnd(failure, rate);
      add('background-gameplay', clip.start, end - clip.start, looks.gameplay);
    }
  }
  return clips;
}

/**
 * The time line of a new project: the structure of the play (the "Background" track with a clip
 * under each scene; the "Playfield" track with the whole play and, for a failed play, the failure
 * effect; the "Cards" track with the enabled intro cards and the results when the rules have
 * them; the gameplay audio and the cards' music) with the layout preset's tracks laid over it
 * (`layLayoutPresetTracks`): their order, folders, clips and links are the layout preset's, the
 * element clips over the play reading the replay from where the playfield is.
 *
 * Audio: "Gameplay audio" with the play's sound and the failure's, "Card music" with a song clip
 * per card that has music (the intro cards continue one preview, the results of a passed play
 * play on at the play's rate; those of a failed play have none). Each card is linked to its song
 * and to the background clip under it; the play and the failure to their sounds.
 *
 * Throws a `RangeError` for play facts that cannot make a time line (no play to show), and for
 * layout preset tracks that do not make a valid one.
 *
 * `report`, when given, is filled in with what laying the layout preset's tracks could not do as
 * the layout preset has it: how many clips are disabled for want of a place, and how many were
 * left out.
 */
export function buildEditTimeline(
  input: BuildInput,
  report?: { unplaced: number; dropped: number },
): EditTimeline {
  const { rules, facts } = input;
  const { mix } = rules;
  const { play } = facts;
  const rate = play.clockRate;
  if (!(rate > 0) || !Number.isFinite(rate))
    throw new RangeError('The clock rate must be positive');
  if (!(playEnd(play) - play.start >= MIN_SEGMENT_MS)) {
    throw new RangeError(`The play must last at least ${MIN_SEGMENT_MS} ms`);
  }
  const seed = input.seed ?? DEFAULT_PLAYFIELD_SEED;
  const sequence = sequenceClips(input, seed);
  const links: Link[] = [];
  const link = (video: VideoClip, ...others: readonly { id: string }[]): void => {
    const clips = [video.id, ...others.map((other) => other.id)].sort();
    links.push({ id: `link-${video.id}`, clips, fadesLinked: true });
  };

  const gameplaySounds: AudioClip[] = [];
  const music: SongClip[] = [];
  let preview = previewPoint(facts);
  let stoppedAt = play.start;
  const failed = play.failTime !== null;
  // The first and the last of the intro cards, by place in the sequence.
  const introAt = sequence.flatMap((clip, at) =>
    clip.kind === 'scene' && clip.scene !== 'results' ? [at] : [],
  );
  const firstIntro = introAt[0];
  const lastIntro = introAt[introAt.length - 1];
  for (const [at, clip] of sequence.entries()) {
    if (clip.kind === 'playfield') {
      const { inPoint, outPoint } = clip;
      const sound = {
        id: 'gameplay-audio-1',
        ...gameplayAudioClip(
          clip.start,
          { part: 'play', inPoint, outPoint },
          mix.gameplay.stems,
          seed.ignoreBeatmapHitsounds,
          seed.look.skinId,
        ),
      };
      gameplaySounds.push(sound);
      link(clip, sound);
      stoppedAt = outPoint;
    } else if (clip.kind === 'fail') {
      const sound = {
        id: 'fail-audio',
        ...gameplayAudioClip(
          clip.start,
          { part: 'fail', duration: clip.duration },
          mix.gameplay.stems,
          seed.ignoreBeatmapHitsounds,
          seed.look.skinId,
        ),
      };
      gameplaySounds.push(sound);
      link(clip, sound);
    } else if (clip.kind === 'scene') {
      const intro = clip.scene === 'playerCard' || clip.scene === 'beatmapCard';
      let sound: SongClip | null = null;
      if (intro && rules.intro.music === 'preview') {
        sound = {
          id: cardMusicId(clip.id),
          ...songClip(clip.start, preview, clip.duration, 'normal'),
        };
        preview += clip.duration;
        Object.assign(
          sound,
          cardSongFades(
            clip.scene,
            { first: at === firstIntro, last: at === lastIntro },
            rules.transitions,
            rules.outro.music,
          ),
        );
      } else if (clip.scene === 'results' && rules.outro.music === 'continue' && !failed) {
        const from = Math.max(0, stoppedAt);
        sound = { id: cardMusicId(clip.id), ...songClip(clip.start, from, clip.duration, 'play') };
        Object.assign(
          sound,
          cardSongFades(
            'results',
            { first: false, last: false },
            rules.transitions,
            rules.outro.music,
          ),
        );
      }
      // The card, its song and the background under it are one link: what lengthens, moves or
      // goes with the card takes the others along.
      const background = { id: sceneBackgroundId(clip.id) };
      if (sound === null) {
        link(clip, background);
      } else {
        fitFades(sound, clip.duration);
        music.push(sound);
        link(clip, sound, background);
      }
    }
  }
  links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const built: EditTimeline = {
    ...(input.shape === 'vertical' ? { shape: input.shape } : {}),
    clockRate: rate,
    playExtent: { start: play.start, end: playEnd(play) },
    video: [
      videoTrack(
        STRUCTURE_IDS.background,
        'Background',
        backgroundClips(sequence, input.backgrounds ?? DEFAULT_BACKGROUNDS, {
          rate,
          shape: input.shape ?? 'horizontal',
        }),
      ),
      videoTrack(
        STRUCTURE_IDS.playfield,
        'Playfield',
        sequence.filter((clip) => clip.kind === 'playfield' || clip.kind === 'fail'),
      ),
      videoTrack(
        STRUCTURE_IDS.cards,
        'Cards',
        sequence.filter((clip) => clip.kind === 'scene'),
      ),
    ],
    audio: [
      audioTrack(
        STRUCTURE_IDS.gameplayAudio,
        'Gameplay audio',
        gameplaySounds,
        mix.gameplay.volumeDb,
      ),
      audioTrack(STRUCTURE_IDS.cardMusic, 'Card music', music, mix.cardMusic.volumeDb),
    ],
    groups: [],
    links,
    master: { ...mix.master },
  };
  setRuleTransitions(built, {
    intro: rules.transitions.intro,
    results: rules.transitions.results,
    failureOut: rules.failure.out,
  });
  // A skin element the tracks give no skin of its own starts with the seed's.
  const tracks = withSkinFallback(
    input.tracks,
    { skinId: seed.look.skinId, ignoreBeatmapSkin: seed.look.ignoreBeatmapSkin },
    input.styles,
  );
  const laid = layLayoutPresetTracks(built, tracks, facts.appears);
  // The play's picture and sound follow the cards' transitions: after the tracks are laid, which
  // are the ones the play's picture is on.
  setPlaySide(laid.timeline, rules.transitions);
  followPlayOnResults(laid.timeline);
  if (report !== undefined) {
    report.unplaced = laid.unplaced;
    report.dropped = laid.dropped;
  }
  return laid.timeline;
}
