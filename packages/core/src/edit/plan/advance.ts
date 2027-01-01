/**
 * What going through a frame without drawing it needs of its plan: the playbacks it reads (and
 * the beatmap time each is read at), and the plays and failure effects whose cursor trail and
 * shakes have to move on. It is what `planOfSelection` says of those, left at that: the clips
 * the frame shows are chosen once (`selectFrame`), and each subframe only works out its times.
 */

import type { VideoClip } from '../edit-timeline.ts';
import type { LayoutRect } from '../../styles/reference-frame.ts';
import {
  finalFromOfClip,
  needsPlayback,
  replayInPoint,
  replaySession,
  replayTime,
} from '../replay.ts';
import type { ReplayRange } from '../replay.ts';
import { comparesPlays, extentOf, playField, playOf, sidesOf } from '../plays.ts';
import type { PlayNumber, PlaysFacts } from '../plays.ts';
import type { EditTimeline, OtherPlay, PlayfieldLook } from '../edit-timeline.ts';
import { effectLength } from './held-failures.ts';
import { clipsOf } from './select.ts';
import type { FrameSelection } from './select.ts';
import { fraction } from './window-math.ts';

/** A play the frame draws, whose cursor trail and shakes go on. */
export interface PlayStage {
  kind: 'play';
  session: string;
  play?: OtherPlay;
  look: PlayfieldLook;
  rect: LayoutRect | null;
}

/** A failure effect the frame draws, over its own playback of the play, at `progress` (0 to 1). */
export interface FailStage {
  kind: 'fail';
  clipId: string;
  play?: OtherPlay;
  progress: number;
  rect: LayoutRect | null;
}

/** What a frame reads of the replay at one subframe's time. */
export interface FrameAdvance {
  /** The playbacks the frame reads with the beatmap time each is read at, in drawing order. */
  reads: { session: string; play?: OtherPlay; time: number }[];
  /** The plays and failure effects, back to front. */
  stages: (PlayStage | FailStage)[];
}

/** A session and where in its replay it is read from. */
interface SessionRead {
  readonly session: string;
  readonly play: PlayNumber;
  readonly inPoint: number;
  readonly start: number;
  readonly range: Readonly<ReplayRange>;
}

/** What a frame's picks say of the replay, the same for each of its subframes. */
export interface AdvanceTemplate {
  /** The sessions read, in drawing order. */
  readonly sessions: readonly SessionRead[];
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
}

/** The sessions a clip that reads the replay reads (one of both plays: two), and where in it from. */
function readsOf(
  timeline: Readonly<EditTimeline>,
  clip: VideoClip,
  facts: PlaysFacts,
): SessionRead[] {
  const { clockRate } = timeline;
  if (!needsPlayback(clip, finalFromOfClip(facts, timeline, clip))) return [];
  const plays = comparesPlays(clip) ? sidesOf(clip) : [playOf(clip)];
  return plays.map((play) => ({
    session: replaySession(clip, clockRate, play),
    play,
    inPoint: replayInPoint(clip),
    start: clip.start,
    range: extentOf(timeline, play),
  }));
}

/**
 * What `picks` read. Every layer reading a session shows the time of the first that is made (the
 * plays' tracks before the elements', each in track order), which is the `inPoint` and `start`
 * kept for the session; the sessions are listed, and the stages made, in the drawing order.
 */
export function advanceTemplate(
  timeline: Readonly<EditTimeline>,
  picks: FrameSelection,
  facts: PlaysFacts,
): AdvanceTemplate {
  const clockRate = timeline.clockRate;
  const source = new Map<string, SessionRead>();
  for (const pass of [1, 2] as const) {
    for (const pick of picks) {
      if (pick === null || pick.pass !== pass) continue;
      for (const clip of clipsOf(pick)) {
        for (const read of readsOf(timeline, clip, facts)) {
          if (!source.has(read.session)) source.set(read.session, read);
        }
      }
    }
  }
  const sessions: SessionRead[] = [];
  const listed = new Set<string>();
  const stages: AdvanceTemplate['stages'][number][] = [];
  const keys = new Set<string>();
  for (const pick of picks) {
    if (pick === undefined || pick === null) continue;
    for (const clip of clipsOf(pick)) {
      for (const read of readsOf(timeline, clip, facts)) {
        keys.add(`session:${read.session}`);
        if (clip.kind === 'playfield') {
          stages.push({
            kind: 'play',
            session: read.session,
            ...playField(read.play),
            look: clip.look,
            rect: clip.transform.rect,
          });
        }
        if (!listed.has(read.session)) {
          listed.add(read.session);
          sessions.push(source.get(read.session)!);
        }
      }
      if (clip.kind === 'fail') {
        keys.add(`session:fail:${clip.id}`);
        stages.push({
          kind: 'fail',
          clipId: clip.id,
          ...playField(playOf(clip)),
          start: clip.start,
          duration: effectLength(timeline, clip),
          rect: clip.transform.rect,
        });
      }
    }
  }
  return { sessions, stages, keys, clockRate };
}

/** What going through the frame of `template` needs at `time` (a subframe's). */
export function advanceAt(template: AdvanceTemplate, time: number): FrameAdvance {
  const { clockRate } = template;
  return {
    reads: template.sessions.map(({ session, play, inPoint, start, range }) => ({
      session,
      ...playField(play),
      time: replayTime(inPoint, start, time, clockRate, range),
    })),
    stages: template.stages.map((stage) =>
      stage.kind === 'play'
        ? stage
        : {
            kind: 'fail',
            clipId: stage.clipId,
            ...playField(playOf(stage)),
            progress: fraction(time - stage.start, stage.duration),
            rect: stage.rect,
          },
    ),
  };
}
