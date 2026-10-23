/**
 * How the export keeps what its playback sessions draw. A session hands its renderer one frame
 * per `update` and then reuses the frame's objects (it empties `notifications` at once); the
 * export draws that frame later, into a target of its choice. So the capture keeps the
 * notifications as they were, and the frame drawn is a shallow copy with them and the frame's
 * wall time.
 *
 * It also tells when a shot of the renderer (its cursor trail and shakes) must start over: when
 * the session drawing it, or the part of the play it shows, changes, or time goes back. A trail
 * carried across a cut would streak across the screen.
 */

import type { ProgramTimeline } from '@ord/core';
import type { SessionRenderer } from '../playback/session.ts';
import type { RenderFrame, RenderNotification } from '../render/types.ts';

/** What a session drew last. */
export interface CapturedFrame {
  frame: RenderFrame | null;
  notifications: RenderNotification[];
}

/** A session renderer that keeps what it is given; `reset` is passed on. */
export function capturingRenderer(reset: () => void): {
  renderer: SessionRenderer;
  captured: CapturedFrame;
} {
  const captured: CapturedFrame = { frame: null, notifications: [] };
  return {
    captured,
    renderer: {
      render: (frame) => {
        captured.frame = frame;
        captured.notifications = [...(frame.notifications ?? [])];
      },
      reset,
    },
  };
}

/** The captured frame to draw, at wall time `wallTime`, with its notifications. */
export function capturedFrame(captured: CapturedFrame, wallTime: number): RenderFrame {
  if (captured.frame === null) throw new Error('The session has drawn nothing yet.');
  return { ...captured.frame, notifications: captured.notifications, wallTime };
}

/**
 * The part of the play beatmap time `time` is in: the index of the gameplay clip whose range
 * holds it, or -1 between them (a fast-forward's skipped part).
 */
export function playPartAt(timeline: ProgramTimeline, time: number): number {
  return timeline.clips.findIndex(
    (clip) => clip.kind === 'gameplay' && clip.from <= time && time <= clip.to,
  );
}

/** Follows what each shot of the renderer last drew, to tell when it must start over. */
export class ShotTracker {
  private readonly last: ({ session: number; part: number; time: number } | null)[] = [null, null];

  /**
   * Shot `shot` draws session `session` at `time` in part `part`; true when the shot must start
   * over first (another session or part than it drew last, or an earlier time).
   */
  moved(shot: 0 | 1, session: number, part: number, time: number): boolean {
    const last = this.last[shot] ?? null;
    this.last[shot] = { session, part, time };
    return last === null || last.session !== session || last.part !== part || time < last.time;
  }
}
