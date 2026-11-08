/**
 * What the player's controller needs of a session (`ControlledSession`), and what takes its
 * commands and frame loop over while the studio is open (`TransportDelegate`). They are types
 * of their own so that the controller (the player) and the studio, which plays the video in its
 * place, share them without importing each other.
 */

import type { PlayerAction } from '../keys/shortcuts.ts';
import type { PlaybackSession } from './session.ts';

/** What the controller uses of a session. */
export type ControlledSession = Pick<
  PlaybackSession,
  | 'playing'
  | 'status'
  | 'time'
  | 'pause'
  | 'start'
  | 'begin'
  | 'resume'
  | 'moveTo'
  | 'prepare'
  | 'update'
  | 'stop'
  | 'setPlaybackSpeed'
  | 'setRenderer'
>;

/**
 * What takes the commands and the frame loop in place of the session while the studio is open:
 * the studio plays the video in video time, so the player's play, move and step act on that. The
 * times it is given and gives are the beatmap's (of the play the playhead is in).
 */
export interface TransportDelegate {
  playing(): boolean;
  /** The beatmap time of the play the playhead is in (where a marker jump goes from). */
  beatmapTime(): number;
  playPause(): void;
  pause(): void;
  step(action: Extract<PlayerAction, { type: 'jump' | 'frame' }>): void;
  seekTo(time: number): void;
  scrubStart(): void;
  scrub(time: number): void;
  scrubEnd(): void;
  /** Called on every animation frame; says what the panel shows. */
  frame(): { readonly time: number; readonly playing: boolean };
}
