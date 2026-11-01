/**
 * How the export keeps what its playback sessions draw. A session hands its renderer one frame
 * per `update` and then reuses the frame's objects (it empties `notifications` at once); the
 * export draws that frame later, into a target of its choice. So the capture keeps the
 * notifications as they were, and the frame drawn is a shallow copy with them and the frame's
 * wall time.
 */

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
