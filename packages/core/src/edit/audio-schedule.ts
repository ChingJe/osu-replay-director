/**
 * What the video's audio plays (`AudioSchedule`): which sounds, where in the video, how loud. A
 * pure function of the time line and the play facts; the renderer adds the hit sound samples and
 * the song's PCM and mixes it. The preview's sound is the same schedule.
 *
 * This module fixes the schedule's shape; `audioSchedule` itself is not written yet.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { ElementType } from '../styles/element-types.ts';
import type { EditTimeline } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import type { PlayFacts } from './play-facts.ts';

export interface AudioScheduleOptions {
  /** True for the preview: solo applies (the export always ignores it). */
  preview: boolean;
  /** The soloed audio tracks' ids (the preview only). */
  solo: ReadonlySet<string>;
  /** Only video ms `[start, end)`, with the video's fades at its ends; null for the whole video. */
  range: { start: number; end: number } | null;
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

/** A linear gain over video time: `constant` times every curve; exactly 1 (no curves) at 0 dB. */
export interface Level {
  constant: number;
  curves: GainCurve[];
}

export interface AudioSchedule {
  durationMs: number;
  /** Gameplay sound: each a source range played at a steady rate (or muted, in a fast-forward) at a time of the video, with its gains. */
  gameplay: {
    clipId: string;
    track: string;
    at: number;
    duration: number;
    source: { from: number; rate: number };
    kind: 'play' | 'fail';
    level: Level;
    stems: { music: Level; hitsounds: Level; effects: Level };
  }[];
  /** One-off sounds: a fast-forward's whoosh, the skin's failsound. */
  oneShots: { at: number; sample: 'whoosh' | 'failsound'; level: Level }[];
  songs: {
    clipId: string;
    at: number;
    duration: number;
    from: number;
    speed: 'normal' | 'play';
    level: Level;
  }[];
  media: {
    clipId: string;
    asset: AssetRef;
    at: number;
    duration: number;
    inPoint: number;
    loop: boolean;
    level: Level;
    /** Where it is silent with its picture: the fast-forwards and time skips of the track its linked video clip follows. */
    silentDuring: { at: number; duration: number }[];
  }[];
}

/**
 * The schedule of `timeline` for `facts`.
 *
 * Not written yet: it throws.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function audioSchedule(
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlayFacts>,
  options: Readonly<AudioScheduleOptions>,
): AudioSchedule {
  throw new Error(
    `audioSchedule is not implemented yet (${timeline.audio.length} tracks, ${facts.play.clockRate}x, preview ${options.preview})`,
  );
}
