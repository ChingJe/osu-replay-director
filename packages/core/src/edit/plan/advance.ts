/**
 * What going through a frame without drawing it needs of its plan: the playbacks it reads (and
 * the beatmap time each is read at), and the plays and failure effects whose cursor trail and
 * shakes have to move on. It is what `planOfSelection` says of those, left at that: the clips
 * the frame shows are chosen once (`selectFrame`), and each subframe only works out its times.
 */

import type { VideoClip } from '../edit-timeline.ts';
import type { FailureStyle } from '../play-facts.ts';
import type { LayoutRect } from '../../styles/reference-frame.ts';
import {
  needsPlayback,
  replayClipOrigin,
  replayInPoint,
  replaySession,
  replayTime,
} from '../replay.ts';
import type { EditTimeline, PlayfieldLook } from '../edit-timeline.ts';
import { clipsOf } from './select.ts';
import type { FrameSelection } from './select.ts';
import { fraction } from './window-math.ts';

/** A play the frame draws, whose cursor trail and shakes go on. */
export interface PlayStage {
  kind: 'play';
  session: string;
  look: PlayfieldLook;
  rect: LayoutRect | null;
}

/** A failure effect the frame draws, over its own playback of the play, at `progress` (0 to 1). */
export interface FailStage {
  kind: 'fail';
  clipId: string;
  style: FailureStyle;
  progress: number;
  rect: LayoutRect | null;
}

/** What a frame reads of the replay at one subframe's time. */
export interface FrameAdvance {
  /** The playbacks the frame reads with the beatmap time each is read at, in drawing order. */
  reads: { session: string; time: number }[];
  /** The plays and failure effects, back to front. */
  stages: (PlayStage | FailStage)[];
}

/** What a frame's picks say of the replay, the same for each of its subframes. */
export interface AdvanceTemplate {
  /** The sessions read, in drawing order, and where in the replay each is read from. */
  readonly sessions: readonly { session: string; inPoint: number; start: number }[];
  /**
   * The plays and failure effects, back to front; a failure effect's `progress` is that of a
   * clip's start.
   */
  readonly stages: readonly (
    PlayStage | (Omit<FailStage, 'progress'> & { start: number; duration: number })
  )[];
  /**
   * The keys of what the frame draws that goes on from one frame to the next: the playbacks, by
   * session. An element does not go on from frame to frame: what it shows is a function of the
   * playback it reads and the time.
   */
  readonly keys: ReadonlySet<string>;
  readonly clockRate: number;
  readonly extent: Readonly<{ start: number; end: number }>;
}

/** The session a clip that reads the replay reads, and where in the replay it reads from. */
function readOf(clip: VideoClip, clockRate: number, finalFrom: number) {
  if (!needsPlayback(clip, finalFrom)) return null;
  return {
    session: replaySession(replayClipOrigin(clip, clockRate)),
    inPoint: replayInPoint(clip),
    start: clip.start,
  };
}

/**
 * What `picks` read. Every layer reading a session shows the time of the first that is made (the
 * plays' tracks before the elements', each in track order), which is the `inPoint` and `start`
 * kept for the session; the sessions are listed, and the stages made, in the drawing order.
 */
export function advanceTemplate(
  timeline: Readonly<EditTimeline>,
  picks: FrameSelection,
  finalFrom: number,
): AdvanceTemplate {
  const clockRate = timeline.clockRate;
  const source = new Map<string, { inPoint: number; start: number }>();
  for (const pass of [1, 2] as const) {
    for (const pick of picks) {
      if (pick === null || pick.pass !== pass) continue;
      for (const clip of clipsOf(pick)) {
        const read = readOf(clip, clockRate, finalFrom);
        if (read !== null && !source.has(read.session)) source.set(read.session, read);
      }
    }
  }
  const sessions: { session: string; inPoint: number; start: number }[] = [];
  const listed = new Set<string>();
  const stages: AdvanceTemplate['stages'][number][] = [];
  const keys = new Set<string>();
  for (const pick of picks) {
    if (pick === undefined || pick === null) continue;
    for (const clip of clipsOf(pick)) {
      const read = readOf(clip, clockRate, finalFrom);
      if (read !== null) {
        keys.add(`session:${read.session}`);
        if (clip.kind === 'playfield') {
          stages.push({
            kind: 'play',
            session: read.session,
            look: clip.look,
            rect: clip.transform.rect,
          });
        }
        if (!listed.has(read.session)) {
          listed.add(read.session);
          sessions.push({ session: read.session, ...source.get(read.session)! });
        }
      } else if (clip.kind === 'fail') {
        keys.add(`session:fail:${clip.id}`);
        stages.push({
          kind: 'fail',
          clipId: clip.id,
          style: clip.style,
          start: clip.start,
          duration: clip.duration,
          rect: clip.transform.rect,
        });
      }
    }
  }
  return { sessions, stages, keys, clockRate, extent: timeline.playExtent };
}

/** What going through the frame of `template` needs at `time` (a subframe's). */
export function advanceAt(template: AdvanceTemplate, time: number): FrameAdvance {
  const { clockRate, extent } = template;
  return {
    reads: template.sessions.map(({ session, inPoint, start }) => ({
      session,
      time: replayTime(inPoint, start, time, clockRate, extent),
    })),
    stages: template.stages.map((stage) =>
      stage.kind === 'play'
        ? stage
        : {
            kind: 'fail',
            clipId: stage.clipId,
            style: stage.style,
            progress: fraction(time - stage.start, stage.duration),
            rect: stage.rect,
          },
    ),
  };
}
