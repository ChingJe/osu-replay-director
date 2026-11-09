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
import { addPlay, pairedJoins, pairsOf } from './audio-play.ts';
import { cutSchedule } from './audio-range.ts';
import { addSong } from './audio-song.ts';
import { addWhoosh } from './audio-whoosh.ts';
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
  /** The project's frame length, ms (a transition under two frames is a cut). */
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
  /** Gameplay sound: each a source range played at a steady rate (or muted, in a fast-forward) at a time of the video, with its gains. */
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
   * One-off sounds: a fast-forward's whoosh, the skin's failsound. The whoosh is synthesised over
   * its `duration` (the fast-forward's window); a sample such as the failsound has `duration` 0
   * (it plays whole, to its own end, past the clip it belongs to). `offset`: ms of the sound
   * already gone before `at` (a `range` cut into it), else 0 — the mixer starts the sound that far in.
   */
  oneShots: {
    /** The audio track whose clip or join the sound belongs to (the mixer's meters add it to that track). */
    track: string;
    at: number;
    duration: number;
    offset: number;
    sample: 'whoosh' | 'failsound';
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
    loop: boolean;
    level: Level;
    /**
     * Where it is silent with its picture: the fast-forwards and time skips of the track its
     * linked video clip follows. The mixer ramps rather than cutting hard (the export's media
     * sound fades 40 ms, `MEDIA_FADE_MS`, inside the part that sounds at each stop and start).
     */
    silentDuring: { at: number; duration: number }[];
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
 * - **Gameplay sound** of a clip paired with a gameplay clip (linked, in sync, same range)
 *   follows that picture's joins with a neighbour whose sound is paired too: a cut crosses over
 *   20 ms either side in equal power; a fade fades the left sound out over the window's first
 *   half and the right one in over its second; a crossfade crosses both in equal power across the
 *   window (a part past the play's extent is silent); a fast-forward and a time skip leave the
 *   window silent (the sounds end and start 40 ms ramps outside it), the fast-forward adds a
 *   whoosh and the time skip fades the right sound in over the window's last 500 ms or half of
 *   it. Any other gameplay sound plays alone with 20 ms fades.
 * - **Gameplay sound at a card** (a paired gameplay sound next to a card) follows its picture's
 *   window. Where the picture plays on into its handle (a crossfade centred on the cut) the sound
 *   borrows the same part, so the two start (or end) together; where the picture holds one frame
 *   (a window on the card's side, a fade through black) the sound starts at the cut (or ends
 *   there), 20 ms fades at its ends. With `fadeGameplaySound` it also rises (or falls) over the
 *   time the picture's window does: the whole window of a crossfade, the half of a fade that
 *   shows the play. A cut is no window.
 * - **Card music**: a song linked to a card falls over the part of a window with a play that lies
 *   on the card where the card fades out, rises where it fades in (a fade through black: over
 *   the half that shows the card). Between two cards nothing is faded.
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
 * - **Media sound** whose linked picture is an element following a track is silent in that
 *   track's fast-forwards and time skips; one whose file is missing (`options.offline`) is left out.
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
    silent: new Map(),
    failJoins: [],
    playEnds: [],
  };
  collectFailJoins(ctx);
  const pairs = pairsOf(ctx);
  const joins = pairedJoins(ctx, pairs);
  const audioOfPicture = new Map([...pairs].map(([picture, sound]) => [sound, picture]));
  const out: AudioSchedule = {
    durationMs: total,
    master: [],
    gameplay: [],
    oneShots: [],
    songs: [],
    media: [],
  };

  for (const join of new Set(joins.into.values())) {
    if (join.kind === 'fastForward') addWhoosh(ctx, out, join, pairs);
  }
  for (const track of timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      switch (clip.kind) {
        case 'gameplayAudio':
          if (clip.part === 'fail') addFail(ctx, out, track, clip);
          else {
            const picture = audioOfPicture.get(clip.id);
            addPlay(ctx, out, track, clip, {
              into: picture === undefined ? null : (joins.into.get(picture) ?? null),
              outOf: picture === undefined ? null : (joins.outOf.get(picture) ?? null),
            });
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
