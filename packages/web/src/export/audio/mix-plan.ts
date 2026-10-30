/**
 * The offline mix of an export: what sounds when in the video, as data (`MixPlan`), built from
 * the program's time line and the play's sounds (`planMix`), then rendered sample by sample by
 * our own mixer (`mixer.ts`) into 48 kHz stereo, normalised (`loudness.ts`) and encoded. Our own
 * mixer, not an `OfflineAudioContext`: the result is the same on every computer, it runs in
 * tests without a browser, and it reuses the player's time-stretching (`MusicRenderer`) so the
 * video sounds as the preview did.
 *
 * How the program sounds (video time):
 * - **gameplay** clips play the song at the play's rate and pitch (DT keeps the pitch, NC raises
 *   it, as `musicPitch`), and every hit sound of the clip's beatmap time (`soundTimeline`, plus
 *   the slider slide and spinner spin loops of `loopSpans`), on the effects bus.
 * - **cut**: the music ends and starts with 40 ms fades ({@link CUT_FADE_MS}); a hit sound or
 *   loop still sounding at the end of the clip fades out over the same 40 ms, so that it does not
 *   ring on into the next clip (the same at a fast-forward, a time skip card and the end of the
 *   video).
 * - **fade**: the music and sounds fade out over the first half and in over the second.
 * - **crossfade**: both sides play, equal-power crossfaded over the transition.
 * - Through a fade or a crossfade, a side whose play time would go before the play's start or
 *   after its end (the fail of a failed play) holds its picture still there; its music and
 *   sounds stop there, with a 10 ms fade.
 * - **fastForward**: the music and hit sounds are silent; a soft whoosh (synthesised filtered
 *   noise, no sample file) plays over the transition at -18 dBFS.
 * - **card**: silence, with the music of the next segment fading in over its last 500 ms.
 * - **intro**: with `IntroSettings.music` `preview`, the song from its preview point (40 % of its
 *   length when it has none) at rate 1, fading in over `AudioSettings.fadeInMs` and out over the
 *   last second of the intro.
 * - **outro**: with `OutroSettings.music` `continue`, the song from where the last segment ended,
 *   at the play's rate, fading out over `AudioSettings.fadeOutMs` before the end of the video.
 * - **failEffect**: `classic`: the music slows to a stop over the effect (its rate falls
 *   linearly to 0, pitch with it) and the skin's `failsound` plays at the fail; `freeze`: the
 *   music fades out over 500 ms and `failsound` plays.
 * - The whole video fades in over `fadeInMs` (when it starts with gameplay) and out over
 *   `fadeOutMs` at its end.
 * - **video elements** set to mix their sound in play it from the element's time wherever the
 *   element shows (see `media-cues.ts`): on across cuts, silent through fast-forwards and time
 *   skip cards.
 *
 * Volumes: music × `volumeGain(music)`, effects × `volumeGain(effects)` × each sample's hit
 * sound volume (as the `HitSoundPlayer` plays it), a video element's sound × its own volume; the
 * master volume is not applied.
 */

import type { ProgramClip, ProgramTimeline } from '@ord/core';
import type { MusicSpeed } from '../../audio/music-render.ts';
import type { TimedSound } from '../../playback/sounds.ts';
import { volumeGain } from '../../audio/volume.ts';
import { equalPower, gainAt, minCurve, rampDown, rampUp } from './gain-curve.ts';
import type { LoopSpan } from './loops.ts';
import { planMedia } from './media-cues.ts';
import type { MediaCue, MixMedia } from './media-cues.ts';
import type { MixSoundAction } from './samples.ts';

/** Fade in and out at a cut, ms. */
export const CUT_FADE_MS = 40;

/** Planar PCM: one array per channel, all the same length. */
export interface Pcm {
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
}

/** A gain over time: straight lines between the points (video ms); before the first and after the last, their gains. */
export type GainCurve = readonly { readonly at: number; readonly gain: number }[];

/** A stretch of the song in the video. */
export interface MusicCue {
  /** Where it starts and how long it plays, video ms. */
  readonly at: number;
  readonly duration: number;
  /** Where in the song it starts, ms of the audio file. */
  readonly from: number;
  /** Rate and pitch, as the player's music (`MusicSpeed`). */
  readonly speed: MusicSpeed;
  /**
   * For the classic failure effect: the rate falls linearly from `speed.rate` to 0 over the cue
   * (pitch follows). Absent: constant.
   */
  readonly windDown?: boolean;
  /** Linear gain over the cue (fades, crossfades), multiplied by the music volume. */
  readonly gain: GainCurve;
}

/** One sample played in the video. */
export interface SoundCue {
  /** Video ms. */
  readonly at: number;
  /** Key of the decoded sample in `MixAssets.samples` (its URL). */
  readonly sample: string;
  /** Linear gain (the hit sound's volume), multiplied by the effects volume. */
  readonly gain: number;
  /**
   * For loops (slider slide, spinner spin): the sample repeats until `loopUntil` (video ms),
   * at `rate` (a constant, or a curve over video time for the spinner's rising pitch).
   */
  readonly loopUntil?: number;
  readonly rate?: number | GainCurve;
  /** Gain over time on top of `gain` (fades of transitions); 1 when absent. */
  readonly envelope?: GainCurve;
}

export interface MixPlan {
  /** Length of the video, ms (the mix is exactly this long). */
  readonly durationMs: number;
  readonly music: readonly MusicCue[];
  readonly sounds: readonly SoundCue[];
  /** `volumeGain(AudioSettings.music)` and `volumeGain(AudioSettings.effects)`. */
  readonly musicGain: number;
  readonly effectsGain: number;
  /** The whole mix's fade in and out. */
  readonly master: GainCurve;
  /** The fast-forward whooshes: video ms and lengths. */
  readonly whooshes: readonly { readonly at: number; readonly duration: number }[];
  /** The sound of video elements, by element. */
  readonly media: readonly MediaCue[];
}

/** What the plan needs about the play and its audio. */
export interface MixSources {
  timeline: ProgramTimeline;
  /** The play's sounds in beatmap time (`soundTimeline` of one run of the whole play). */
  sounds: readonly TimedSound[];
  loops: readonly LoopSpan[];
  /**
   * Resolves a sound to its sample files and gains (the `HitSoundPlayer`'s lookup, without
   * playing; `mixSampleLookup`): the sounds of `sounds`, the slide loop of a slider (`slide`) and
   * the spinner's spin loop (the skin sound `spinnerspin`). A sound it has no sample for gives
   * an empty list.
   */
  samplesOf(sound: MixSoundAction): readonly { url: string; gain: number }[];
  /** The music's speed in gameplay (rate = clock rate, pitch = `musicPitch`). */
  speed: MusicSpeed;
  /**
   * The song's preview point (ms of the audio file; -1 when none) and length (ms). Beatmap time
   * and the audio file's time are the same clock.
   */
  previewTime: number;
  songLengthMs: number;
  /** What the intro and the outro play (`IntroSettings.music`, `OutroSettings.music`). */
  intro: { music: 'preview' | 'none' };
  outro: { music: 'continue' | 'none' };
  /** The URL of the skin's `failsound`, or null. */
  failSound: string | null;
  musicVolume: number;
  effectsVolume: number;
  fadeInMs: number;
  fadeOutMs: number;
  /** The video elements whose sound is mixed in (none when absent). */
  media?: readonly MixMedia[];
}

/** The music of the next segment fades in over the end of a time skip card, ms. */
const CARD_MUSIC_FADE_MS = 500;
/** The music fades out after a `freeze` failure, ms. */
const FREEZE_FADE_MS = 500;
/** The intro's music fades out over its last second, ms. */
const INTRO_FADE_OUT_MS = 1000;
/** Where the intro plays the song when the beatmap has no preview point, as a part of its length. */
const PREVIEW_FALLBACK = 0.4;

type GameplayClip = Extract<ProgramClip, { kind: 'gameplay' }>;

/**
 * How the song joins one side of a gameplay clip: `length` ms of video added beyond the clip
 * (into a transition, a failure effect or the outro), the music's gain curve there, and whether
 * the hit sounds play on through that part (with `curve` as their envelope). A tail of length 0
 * ends the music with the clip; the sounds then end with it too, under the same `curve`.
 * `withPicture`: the picture plays the play on through that part too (a fade or a crossfade), so
 * the part is limited to the play's extent as the picture is ({@link withinPlay}).
 */
interface Edge {
  readonly length: number;
  readonly curve: GainCurve;
  readonly sounds: boolean;
  readonly withPicture: boolean;
}

/** The music's join at the start of a gameplay clip that follows `previous`. */
function leadEdge(clip: GameplayClip, previous: ProgramClip | undefined): Edge {
  const start = clip.start;
  if (previous?.kind === 'transition') {
    const duration = previous.duration;
    switch (previous.transition) {
      case 'fade':
        return {
          length: duration / 2,
          curve: rampUp(start - duration / 2, start),
          sounds: true,
          withPicture: true,
        };
      case 'crossfade':
        return {
          length: duration,
          curve: equalPower(start - duration, start, 'in'),
          sounds: true,
          withPicture: true,
        };
      case 'card': {
        const length = Math.min(CARD_MUSIC_FADE_MS, duration);
        return { length, curve: rampUp(start - length, start), sounds: false, withPicture: false };
      }
      case 'cut':
      case 'fastForward':
        break;
    }
  }
  // Anything else starts the music afresh: a short fade so that it does not click.
  const fade = Math.min(CUT_FADE_MS, clip.duration / 2);
  return { length: 0, curve: rampUp(start, start + fade), sounds: false, withPicture: false };
}

/** The music's join at the end of a gameplay clip followed by `next`. */
function tailEdge(clip: GameplayClip, next: ProgramClip | undefined, sources: MixSources): Edge {
  const end = clip.start + clip.duration;
  if (next?.kind === 'transition') {
    const duration = next.duration;
    switch (next.transition) {
      case 'fade':
        return {
          length: duration / 2,
          curve: rampDown(end, end + duration / 2),
          sounds: true,
          withPicture: true,
        };
      case 'crossfade':
        return {
          length: duration,
          curve: equalPower(end, end + duration, 'out'),
          sounds: true,
          withPicture: true,
        };
      case 'cut':
      case 'fastForward':
      case 'card':
        break;
    }
  } else if (next?.kind === 'failEffect') {
    // `classic`: the wind-down cue takes over, joined by a short crossfade; `freeze`: the music
    // plays on under the frozen frame and fades out.
    const length = Math.min(next.style === 'classic' ? CUT_FADE_MS : FREEZE_FADE_MS, next.duration);
    return { length, curve: rampDown(end, end + length), sounds: false, withPicture: false };
  } else if (
    next?.kind === 'scene' &&
    next.scene === 'results' &&
    sources.outro.music === 'continue'
  ) {
    // The song plays on through the outro; the video's own fade out ends it.
    return { length: next.duration, curve: [], sounds: false, withPicture: false };
  }
  const fade = Math.min(CUT_FADE_MS, clip.duration / 2);
  return { length: 0, curve: rampDown(end - fade, end), sounds: false, withPicture: false };
}

/** Where an edge is cut short at the play's extent, the music fades over this much, ms. */
const PLAY_EDGE_FADE_MS = 10;

/**
 * `edge` limited to the play's extent: the picture of a fade or a crossfade stops at the play's
 * start and end (beatmap time) and holds still beyond them, so the music stops there too. The
 * edge is shortened, and its curve gets a short fade ({@link PLAY_EDGE_FADE_MS}) at the new end
 * so that the music, caught at part of its gain, does not click.
 */
function withinPlay(
  edge: Edge,
  side: 'lead' | 'tail',
  clip: GameplayClip,
  play: ProgramTimeline['play'],
  rate: number,
): Edge {
  if (!edge.withPicture) return edge;
  const room = side === 'lead' ? (clip.from - play.start) / rate : (play.end - clip.to) / rate;
  if (edge.length <= room) return edge;
  const length = Math.max(0, room);
  const curve =
    side === 'lead'
      ? minCurve(edge.curve, rampUp(clip.start - length, clip.start - length + PLAY_EDGE_FADE_MS))
      : minCurve(
          edge.curve,
          rampDown(
            clip.start + clip.duration + length - PLAY_EDGE_FADE_MS,
            clip.start + clip.duration + length,
          ),
        );
  return { ...edge, length, curve };
}

/** The music cue, the hit sounds and the loops of one gameplay clip. */
function planGameplay(
  clip: GameplayClip,
  lead: Edge,
  tail: Edge,
  sources: MixSources,
  rate: number,
  sounds: SoundCue[],
): MusicCue {
  const toVideo = (time: number): number => clip.start + (time - clip.from) / rate;
  // The beatmap time whose hit sounds are heard: the clip, and the edges that keep them.
  const from = clip.from - (lead.sounds ? lead.length : 0) * rate;
  const to = clip.to + (tail.sounds ? tail.length : 0) * rate;
  // Only sounds that start within the clip are played, but one that starts near its end would
  // ring on into what follows (a whoosh, the next clip): where the music stops with the clip,
  // its fade out stops them too. Where the music plays on (a failure effect, the outro), they do.
  const tailCurve = tail.sounds || tail.length === 0 ? tail.curve : [];
  const envelope = minCurve(lead.sounds ? lead.curve : [], tailCurve);
  const withEnvelope = envelope.length === 0 ? {} : { envelope };

  for (const sound of sources.sounds) {
    if (sound.time < from || sound.time >= to) continue;
    // The failure's sound belongs to the failure effect, which plays it at the fail.
    if (sound.action.type === 'skin' && sound.action.name === 'failsound') continue;
    const at = toVideo(sound.time);
    for (const sample of sources.samplesOf(sound.action)) {
      sounds.push({ at, sample: sample.url, gain: sample.gain, ...withEnvelope });
    }
  }

  for (const span of sources.loops) {
    const start = Math.max(span.start, from);
    const end = Math.min(span.end, to);
    if (!(end > start)) continue;
    const at = toVideo(start);
    const loopUntil = toVideo(end);
    if (span.kind === 'slide') {
      for (const sample of sources.samplesOf({ type: 'slide', info: span.info })) {
        sounds.push({ at, sample: sample.url, gain: sample.gain, loopUntil, ...withEnvelope });
      }
    } else {
      const rateCurve = spinRateCurve(span, start, end, toVideo);
      for (const sample of sources.samplesOf({ type: 'skin', name: 'spinnerspin' })) {
        sounds.push({
          at,
          sample: sample.url,
          gain: sample.gain,
          loopUntil,
          rate: rateCurve,
          ...withEnvelope,
        });
      }
    }
  }

  return {
    at: clip.start - lead.length,
    duration: lead.length + clip.duration + tail.length,
    from: clip.from - lead.length * rate,
    speed: sources.speed,
    gain: minCurve(lead.curve, tail.curve),
  };
}

/** The spin loop's rate over the part `start`–`end` (beatmap ms) of `span`, in video time. */
function spinRateCurve(
  span: Extract<LoopSpan, { kind: 'spin' }>,
  start: number,
  end: number,
  toVideo: (time: number) => number,
): number | GainCurve {
  const steps: GainCurve = span.rates.map((step) => ({ at: step.time, gain: step.rate }));
  const points = [
    { at: toVideo(start), gain: gainAt(steps, start) },
    ...steps
      .filter((step) => step.at > start && step.at < end)
      .map((step) => ({ at: toVideo(step.at), gain: step.gain })),
  ];
  return points.every((point) => point.gain === points[0]!.gain) ? points[0]!.gain : points;
}

/** The mix plan of a program, by the rules above. Pure. */
export function planMix(sources: MixSources): MixPlan {
  const { timeline } = sources;
  const { clips } = timeline;
  const rate = timeline.play.clockRate;
  const music: MusicCue[] = [];
  const sounds: SoundCue[] = [];
  const whooshes: { at: number; duration: number }[] = [];

  // The intro: the scenes before anything else.
  let introEnd = 0;
  for (const clip of clips) {
    if (clip.kind !== 'scene' || (clip.scene !== 'playerCard' && clip.scene !== 'beatmapCard')) {
      break;
    }
    introEnd = clip.start + clip.duration;
  }
  if (introEnd > 0 && sources.intro.music === 'preview') {
    music.push({
      at: 0,
      duration: introEnd,
      from:
        sources.previewTime >= 0 ? sources.previewTime : sources.songLengthMs * PREVIEW_FALLBACK,
      speed: { rate: 1, pitch: 1 },
      gain: minCurve(
        rampUp(0, Math.min(sources.fadeInMs, introEnd)),
        rampDown(Math.max(0, introEnd - INTRO_FADE_OUT_MS), introEnd),
      ),
    });
  }

  clips.forEach((clip, index) => {
    switch (clip.kind) {
      case 'gameplay': {
        const { play } = timeline;
        const lead = withinPlay(leadEdge(clip, clips[index - 1]), 'lead', clip, play, rate);
        const tail = withinPlay(
          tailEdge(clip, clips[index + 1], sources),
          'tail',
          clip,
          play,
          rate,
        );
        music.push(planGameplay(clip, lead, tail, sources, rate, sounds));
        return;
      }
      case 'transition':
        if (clip.transition === 'fastForward' && clip.duration > 0) {
          whooshes.push({ at: clip.start, duration: clip.duration });
        }
        return;
      case 'failEffect': {
        const end = clip.start + clip.duration;
        if (clip.style === 'classic') {
          const fade = Math.min(CUT_FADE_MS, clip.duration / 2);
          music.push({
            at: clip.start,
            duration: clip.duration,
            from: clip.at,
            speed: sources.speed,
            windDown: true,
            gain: minCurve(rampUp(clip.start, clip.start + fade), rampDown(end - fade, end)),
          });
        }
        if (sources.failSound !== null)
          sounds.push({ at: clip.start, sample: sources.failSound, gain: 1 });
        return;
      }
      case 'scene':
        return;
    }
  });

  const durationMs = timeline.durationMs;
  const fadeIn =
    clips[0]?.kind === 'gameplay' ? rampUp(0, Math.min(sources.fadeInMs, durationMs)) : [];
  const fadeOut = rampDown(Math.max(0, durationMs - sources.fadeOutMs), durationMs);
  return {
    durationMs,
    music,
    // `Array.prototype.sort` is stable: sounds of the same instant keep their order.
    sounds: sounds.sort((a, b) => a.at - b.at),
    musicGain: volumeGain(sources.musicVolume),
    effectsGain: volumeGain(sources.effectsVolume),
    master: minCurve(fadeIn, fadeOut),
    whooshes,
    media: (sources.media ?? []).flatMap((media) => planMedia(media, timeline)),
  };
}
