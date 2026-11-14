/**
 * What the video's audio plays (`AudioSchedule`): which sounds, where in the video, how loud. A
 * pure function of the time line and the play facts; the renderer adds the hit sound samples and
 * the song's PCM and mixes it. The preview's sound is the same schedule.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { ElementType } from '../styles/element-types.ts';
import { audible } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import { collectFailJoins, addFail } from './audio-fail.ts';
import { addMedia } from './audio-media.ts';
import { addPlay, playNeighbours } from './audio-play.ts';
import { cutSchedule } from './audio-range.ts';
import { addSong } from './audio-song.ts';
import { clipPlaces, timelineEnd } from './clips.ts';
import type { AudioGroup, EditTimeline } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { minCurve, rampDown, rampUp } from './gain-curve.ts';
import type { PlayFacts } from './play-facts.ts';

export interface AudioScheduleOptions {
  /** True for the preview: solo applies (the export always ignores it). */
  preview: boolean;
  /** The soloed audio tracks' ids (the preview only). */
  solo: ReadonlySet<string>;
  /**
   * Only video ms `[start, end)`; null for the whole video. `fadeMs` fades the sound in and out
   * at the two ends of the span (each fade at most half the span); 0: the span is cut hard.
   */
  range: { start: number; end: number; fadeMs: number } | null;
  /** The hashes of missing files: their clips are left out (silent). */
  offline: ReadonlySet<string>;
  /**
   * The elements of the layout (element id → type and file), for a sound clip whose source is an
   * element (`source.kind: 'element'`): the schedule needs the element's video file (`media.asset`)
   * and its type, which the time line does not hold. `asset` is null for an element without a file.
   */
  elements: ReadonlyMap<string, { type: ElementType; asset: AssetRef | null }>;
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
 * A gameplay item's wind-down (the classic failure): over `total` ms of video the speed, and the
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
  /**
   * The whole mix's gain over the video's time: the fades at the two ends of an exported range
   * (`range.fadeMs`); empty without them. The schedule's other levels do not include it. Loudness
   * normalisation is the mixer's.
   */
  master: GainCurve;
  /** Gameplay sound: each a source range played at a steady rate at a time of the video, with its gains. */
  gameplay: {
    clipId: string;
    track: string;
    at: number;
    duration: number;
    source: { from: number; rate: number };
    kind: 'play' | 'fail';
    /** The classic failure's wind-down, else null. */
    windDown: WindDown | null;
    level: Level;
    stems: { music: Level; hitsounds: Level; effects: Level };
  }[];
  /**
   * One-off sounds: the skin's failsound. A sample has `duration` 0 (it plays whole, to its own
   * end, past the clip it belongs to). `offset`: ms of the sound already gone before `at` (a
   * `range` cut into it), else 0 — the mixer starts the sound that far in.
   */
  oneShots: {
    /** The audio track whose clip the sound belongs to (the mixer's meters add it to that track). */
    track: string;
    at: number;
    duration: number;
    offset: number;
    sample: 'failsound';
    level: Level;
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
    level: Level;
  }[];
}

/**
 * The master curve of the span `[from, to)` of the video (in the span's own time, from 0): the
 * range's fade in and out, each at most half the span; empty when the range does not fade.
 */
function masterCurve(options: Readonly<AudioScheduleOptions>, from: number, to: number): GainCurve {
  const fadeMs = options.range?.fadeMs ?? 0;
  const length = to - from;
  const fade = Math.min(fadeMs, length / 2);
  if (!(fade > 0)) return [];
  return minCurve(rampUp(0, fade), rampDown(length - fade, length));
}

/**
 * The schedule of `timeline` for `facts`: the sounds of the enabled clips of the tracks that are
 * mixed, in the order of the tracks, then by time.
 *
 * - **Gameplay sound**: a play sound touching another on its audio track continues it
 *   seamlessly when they are stretches of one source (the same origin), and crosses over from it
 *   20 ms either side of the cut in equal power otherwise (a side with no sound left is silent
 *   there, with a 10 ms fade). One with no neighbour has 20 ms fades at its ends. The pictures
 *   play no part: what the video shows does not shape the sound.
 * - **Card music**: a song plays as its clip says.
 * - **Failure**: a gameplay sound that ends where a mixed failure sound (of a known style) starts
 *   flows into it without a gap or a click. `freeze`: it ends without a fade and the failure's
 *   sound, with no fade in, goes on from it (then fades out over 500 ms); `classic`: it plays on
 *   40 ms into the effect, a linear crossfade with the failure's sound fading in (the two gains
 *   sum to 1). A failure's sound with no gameplay sound before it fades in over 20 ms (a classic:
 *   40 ms). The skin's failsound plays to its own end: the failure clip's fade out does not cut
 *   it off, so it goes on past the failure effect, into the results.
 * - **Levels** multiply: the track, its audio group, the clip's gain, its fades, its volume line,
 *   the master volume (not while the master normalises: its target sets the level, except at
 *   the silence setting) and the shapes above; 0 dB is exactly 1 and makes no curve.
 * - **Media sound** whose file is missing (`options.offline`) is left out.
 * - **Master**: with a `range` that has a `fadeMs`, the whole mix fades in and out at both ends of
 *   that span; nothing else fades it.
 * - Only video time `[0, length)` is scheduled; with a `range`, that span of it, as time 0 on.
 *
 * Pure: the same input gives the same schedule.
 */
export function audioSchedule(
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlayFacts>,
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
  const groups = new Map<string, AudioGroup>();
  for (const group of timeline.groups) if (group.kind === 'audio') groups.set(group.id, group);
  const ctx: Context = {
    timeline,
    facts,
    options,
    places: clipPlaces(timeline),
    groups,
    soloOn: options.preview && timeline.audio.some((track) => options.solo.has(track.id)),
    failJoins: [],
    playEnds: [],
  };
  collectFailJoins(ctx);
  const out: AudioSchedule = {
    durationMs: total,
    master: [],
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
      }
    }
  }
  // `sort` is stable: sounds that start together keep the order of their tracks.
  out.gameplay.sort((a, b) => a.at - b.at);
  out.oneShots.sort((a, b) => a.at - b.at);
  out.songs.sort((a, b) => a.at - b.at);
  out.media.sort((a, b) => a.at - b.at);
  return cutSchedule(out, from, to, timeline.clockRate, masterCurve(options, from, to));
}
