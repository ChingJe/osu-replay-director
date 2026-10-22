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
 * - **cut**: the music ends and starts with 40 ms fades ({@link CUT_FADE_MS}); hit sounds are not
 *   cut.
 * - **fade**: the music and sounds fade out over the first half and in over the second.
 * - **crossfade**: both sides play, equal-power crossfaded over the transition.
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
 *
 * Volumes: music × `volumeGain(music)`, effects × `volumeGain(effects)` × each sample's hit
 * sound volume (as the `HitSoundPlayer` plays it); the master volume is not applied.
 */

import type { ProgramTimeline } from '@ord/core';
import type { MusicSpeed } from '../../audio/music-render.ts';
import type { TimedSound } from '../../play/sounds.ts';
import type { LoopSpan } from './loops.ts';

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
}

/** What the plan needs about the play and its audio. */
export interface MixSources {
  timeline: ProgramTimeline;
  /** The play's sounds in beatmap time (`soundTimeline` of one run of the whole play). */
  sounds: readonly TimedSound[];
  loops: readonly LoopSpan[];
  /** Resolves a sound to its sample files and gains (the `HitSoundPlayer`'s lookup, without playing). */
  samplesOf(sound: TimedSound['action']): readonly { url: string; gain: number }[];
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
}

/** The mix plan of a program, by the rules above. Pure. */
export function planMix(sources: MixSources): MixPlan {
  void sources;
  throw new Error('not implemented');
}
