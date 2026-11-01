/**
 * Edit time lines for the end-to-end tests of exports: the time line of the studio's choices
 * (`ProgramSettings`: cards, kept parts, transitions, the failure screen) for a play whose facts the
 * test knows, made as the page makes a job's (`bridgeTimeline`).
 */
import { timelineFromProgram } from '../packages/core/src/index.ts';
import type { ExportJob, ProgramClip, ProgramSettings } from '../packages/core/src/index.ts';
import type { EditTimeline } from '../packages/core/src/edit/edit-timeline.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { bridgeTimeline } from '../packages/web/src/export/bridge-timeline.ts';

/**
 * The play of the synthetic map the end-to-end tests export, Auto without mods: it starts at the
 * skip target (a second before the first object at 1,000 ms, two before it at least), ends two
 * seconds after the spinner (6,500 ms); the song is the 8-second click track.
 */
export const SYNTHETIC_FACTS: PlayFacts = Object.freeze({
  play: Object.freeze({ start: -1000, end: 8500, failTime: null, clockRate: 1 }),
  previewTime: -1,
  songLength: 8000,
}) as PlayFacts;

/** `SYNTHETIC_FACTS` for a play that fails at `failTime`, or with mods that change its speed. */
export function syntheticFacts(change: {
  failTime?: number | null;
  clockRate?: number;
}): PlayFacts {
  const { failTime = null, clockRate = 1 } = change;
  return {
    ...SYNTHETIC_FACTS,
    play: {
      ...SYNTHETIC_FACTS.play,
      failTime,
      clockRate,
      end: failTime ?? 6500 + 2000 * clockRate,
    },
  };
}

/**
 * The edit time line of `program` for a play with `facts`, drawn as `job` draws (its layout and
 * frame rate).
 */
export function editTimelineOf(
  program: Readonly<ProgramSettings>,
  job: Pick<ExportJob, 'look' | 'video'>,
  facts: PlayFacts = SYNTHETIC_FACTS,
): EditTimeline {
  return bridgeTimeline({
    timeline: timelineFromProgram(program),
    layout: job.look.layout,
    facts,
    frameMs: 1000 / job.video.fps,
  });
}

/**
 * Facts for a play of unknown extent whose time line cuts explicit parts out of it (all the real
 * plays of the end-to-end tests do): the play is taken to be long, so every part fits; only the
 * parts the program names remain in the time line.
 */
export function longPlayFacts(clockRate: number, failTime: number | null = null): PlayFacts {
  return {
    play: { start: 0, end: failTime ?? 3_600_000, failTime, clockRate },
    previewTime: -1,
    songLength: 3_600_000,
  };
}

/**
 * The clips of the main track of `timeline` as the former program had them (scene cards, the
 * kept parts of the play, the failure effect), for the tests that look for what is where in the
 * video. The transitions between parts are not listed.
 */
export function programClipsOf(timeline: Readonly<EditTimeline>): ProgramClip[] {
  const main = timeline.video.find((track) => track.id === 'main');
  const clips: ProgramClip[] = [];
  let segment = 0;
  for (const clip of main?.clips ?? []) {
    switch (clip.kind) {
      case 'scene':
        clips.push({
          kind: 'scene',
          scene: clip.scene,
          start: clip.start,
          duration: clip.duration,
        });
        break;
      case 'gameplay':
        clips.push({
          kind: 'gameplay',
          start: clip.start,
          duration: (clip.outPoint - clip.inPoint) / timeline.clockRate,
          from: clip.inPoint,
          to: clip.outPoint,
          segment: segment++,
        });
        break;
      case 'fail':
        clips.push({
          kind: 'failEffect',
          style: clip.style,
          start: clip.start,
          duration: clip.duration,
          at:
            clips.findLast(
              (c): c is Extract<ProgramClip, { kind: 'gameplay' }> => c.kind === 'gameplay',
            )?.to ?? 0,
        });
        break;
      case 'element':
        break;
    }
  }
  return clips;
}
