/**
 * What the video's audio plays (`AudioSchedule`): which sounds, where in the video, how loud. A
 * pure function of the time line and the play facts; the renderer adds the hit sound samples and
 * the song's PCM and mixes it. The preview's sound is the same schedule.
 */

import type { AssetRef } from '../asset-refs.ts';
import { audible } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import { addFail, collectFailJoins, leaveSongOutOfFailures } from './audio-fail.ts';
import { addMedia } from './audio-media.ts';
import { addPlay, collectSongStarts, playNeighbours } from './audio-play.ts';
import { cutSchedule } from './audio-range.ts';
import { addSong } from './audio-song.ts';
import { addStoryboardSounds, collectStoryboardStretches } from './audio-storyboard.ts';
import { clipPlaces, timelineEnd } from './clips.ts';
import type { EditTimeline, OtherPlay } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import type { PlaysFacts } from './plays.ts';

export interface AudioScheduleOptions {
  /** True for the preview: solo applies (the export always ignores it). */
  preview: boolean;
  /** The soloed audio tracks' ids (the preview only). */
  solo: ReadonlySet<string>;
  /** Only video ms `[start, end)`; null for the whole video. The span is cut hard. */
  range: { start: number; end: number } | null;
  /** The hashes of missing files: their clips are left out (silent). */
  offline: ReadonlySet<string>;
  /** The project's frame length, ms. */
  frameMs: number;
}

/**
 * A linear gain over video time: `constant` times every curve; exactly 1 (no curves) at 0 dB. The
 * master volume (`EditTimeline.master`) is part of `constant`.
 */
export interface Level {
  constant: number;
  curves: GainCurve[];
}

/**
 * A gameplay item's wind-down (the failure effect): over `total` ms of video the speed, and the
 * pitch with it, falls linearly from `source.rate` to 0. The item starts `elapsed` ms into it (0,
 * unless a `range` cut off its start), so `t` ms into the item the speed is
 * `rate · (1 − (elapsed + t) / total)`, and `source.from` is the source position at the item's
 * start (a cut moves it along the falling speed, not along a steady one).
 */
export interface WindDown {
  elapsed: number;
  total: number;
}

export interface AudioSchedule {
  /** The video's length, ms (`timelineEnd`): the end of the last enabled clip on an enabled track, audio included. */
  durationMs: number;
  /** Gameplay sound: each a source range played at a steady rate at a time of the video, with its gains. */
  gameplay: {
    clipId: string;
    play?: OtherPlay;
    track: string;
    at: number;
    duration: number;
    source: { from: number; rate: number };
    kind: 'play' | 'fail';
    /** The failure effect's wind-down, else null. */
    windDown: WindDown | null;
    level: Level;
    stems: { music: Level; hitsounds: Level; effects: Level };
    /** The clip's own choice: every hit sound is the skin's, the beatmap folder's samples left out. */
    ignoreBeatmapHitsounds: boolean;
    /**
     * The skin whose samples the clip's hit sounds and effects are: the clip's own `skinId`; null
     * for a clip an earlier version stored (the skin the play was loaded with is meant).
     */
    skinId: string | null;
  }[];
  /**
   * One-off sounds: the skin's failsound and the samples of the beatmap's storyboard. A sample has
   * `duration` 0 (it plays whole, to its own end, unless its level falls to 0 first). `offset`: ms
   * of the sound (its own ms) already gone before `at` (a `range` cut into it), else 0 — the mixer
   * starts the sound that far in.
   */
  oneShots: {
    /** The play that failed, for the failsound of one besides the first. */
    play?: OtherPlay;
    /** The audio track whose clip the sound belongs to (the mixer's meters add it to that track). */
    track: string;
    at: number;
    duration: number;
    offset: number;
    /** The skin's failsound, or a storyboard's sample by its file as the storyboard writes it. */
    sample: 'failsound' | { storyboard: string };
    /** Ms of the sound played per video ms, the pitch moving with it; absent: 1. */
    rate?: number;
    level: Level;
    /** The clip's own choice: the failsound is the skin's, not one the beatmap's folder has (false for a storyboard's sample, which the choice does not touch). */
    ignoreBeatmapHitsounds: boolean;
    /**
     * The skin whose failsound it is, or the one a storyboard's sample the beatmap's folder lacks
     * is taken from: the clip's own `skinId` (null as for `gameplay`).
     */
    skinId: string | null;
  }[];
  songs: {
    clipId: string;
    track: string;
    at: number;
    duration: number;
    from: number;
    speed: 'normal' | 'play';
    level: Level;
  }[];
  media: {
    clipId: string;
    track: string;
    asset: AssetRef;
    at: number;
    duration: number;
    inPoint: number;
    /** The file's sound tracks the clip plays, mixed (one for most clips). */
    streams: number[];
    loop: boolean;
    /** File ms played per video ms, and whether the pitch stays when it is not 1. */
    speed: number;
    keepPitch: boolean;
    level: Level;
  }[];
}

/**
 * The schedule of `timeline` for `facts`: the sounds of the enabled clips of the tracks that are
 * mixed, in the order of the tracks, then by time.
 *
 * - **Gameplay sound**: a play sound touching another on its audio track continues it seamlessly
 *   when they are stretches of one source (the same play and origin), and crosses over from it
 *   20 ms either side of the cut in equal power otherwise (a side with no sound left is silent
 *   there, with a 10 ms fade). One with no neighbour has 20 ms fades at its ends. The pictures
 *   play no part: what the video shows does not shape the sound.
 * - **Card music**: a song plays as its clip says. A gameplay sound that ends where a song
 *   (at the play's rate, with no fade in) carries on from where the sound stops ends without a
 *   fade: the two are one sound, so there is no dip between them.
 * - **Failure**: a gameplay sound that ends where the mixed sound of a failure effect starts
 *   flows into it without a gap or a click: it plays on 40 ms into the effect, a linear crossfade
 *   with the failure's sound fading in (the two gains sum to 1). A failure's sound with no effect
 *   fades in and out over 20 ms and does not wind down. The skin's failsound plays to its own end:
 *   the failure clip's fade out does not cut it off, so it goes on past the failure effect, into
 *   the results.
 *   Beside another play the song keeps its time and plays once: a failure's sound of the first play
 *   leaves it out for as long as a game sound of that play has it.
 * - **Levels** multiply: the track, the clip's gain, its fades, its volume line,
 *   the master volume (not while the master normalises: its target sets the level, except at
 *   the silence setting) and the shapes above; 0 dB is exactly 1 and makes no curve.
 * - **Media sound** whose file is missing (`options.offline`) is left out.
 * - **The storyboard's sounds**: its samples as one-shots at the play's rate (`audio-storyboard.ts`).
 * - Only video time `[0, length)` is scheduled; with a `range`, that span of it, as time 0 on.
 *
 * Pure: the same input gives the same schedule.
 */
export function audioSchedule(
  timeline: Readonly<EditTimeline>,
  facts: PlaysFacts,
  options: Readonly<AudioScheduleOptions>,
): AudioSchedule {
  const total = timelineEnd(timeline);
  let from = 0;
  let to = total;
  if (options.range !== null) {
    const { start, end } = options.range;
    if (!(Number.isFinite(start) && Number.isFinite(end) && end > start)) {
      throw new RangeError(`Invalid range ${start}–${end}`);
    }
    from = Math.min(total, Math.max(0, start));
    to = Math.min(total, Math.max(from, end));
  }
  const ctx: Context = {
    timeline,
    facts,
    options,
    places: clipPlaces(timeline),
    soloOn: options.preview && timeline.audio.some((track) => options.solo.has(track.id)),
    failJoins: [],
    songStarts: [],
    songStretches: [],
  };
  collectFailJoins(ctx);
  collectSongStarts(ctx);
  const stretches = collectStoryboardStretches(ctx);
  const out: AudioSchedule = {
    durationMs: total,
    gameplay: [],
    oneShots: [],
    songs: [],
    media: [],
  };

  for (const track of timeline.audio) {
    if (!audible(ctx, track)) continue;
    const neighbours = playNeighbours(track, timeline.clockRate);
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      switch (clip.kind) {
        case 'gameplayAudio':
          if (clip.part === 'fail') addFail(ctx, out, track, clip);
          else {
            addPlay(
              ctx,
              out,
              track,
              clip,
              neighbours.get(clip.id) ?? { into: 'none', outOf: 'none' },
            );
          }
          break;
        case 'song':
          addSong(ctx, out, track, clip);
          break;
        case 'media':
          addMedia(ctx, out, track, clip);
          break;
        case 'storyboardAudio':
          addStoryboardSounds(ctx, out, track, clip, stretches.get(clip.id)!);
          break;
      }
    }
  }
  leaveSongOutOfFailures(ctx, out);
  // `sort` is stable: sounds that start together keep the order of their tracks.
  out.gameplay.sort((a, b) => a.at - b.at);
  out.oneShots.sort((a, b) => a.at - b.at);
  out.songs.sort((a, b) => a.at - b.at);
  out.media.sort((a, b) => a.at - b.at);
  return cutSchedule(out, from, to, timeline.clockRate);
}
