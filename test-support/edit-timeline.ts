/**
 * Edit time lines for the end-to-end tests of exports: the time line of the studio's choices
 * (`ProgramSettings`: cards, kept parts, transitions, the failure screen) for a play whose facts the
 * test knows, made as the page makes a job's (`bridgeTimeline`).
 */
import type { ExportJob } from '../packages/core/src/index.ts';
import { clipEnd } from '../packages/core/src/edit/clips.ts';
import type { EditTimeline, VideoClip } from '../packages/core/src/edit/edit-timeline.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { buildEditTimeline } from '../packages/core/src/edit/build-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import type { TimelineRules } from '../packages/core/src/edit/rules.ts';
import { programTimeline } from './program-settings.ts';
import type { ProgramClip, ProgramSettings } from './program-settings.ts';

/**
 * The play of the synthetic map the end-to-end tests export, Auto without mods: it starts at the
 * skip target (a second before the first object at 1,000 ms, two before it at least), ends two
 * seconds after the spinner (6,500 ms); the song is the 8-second click track.
 */
export const SYNTHETIC_FACTS: PlayFacts = Object.freeze({
  play: Object.freeze({ start: -1000, end: 8500, failTime: null, clockRate: 1 }),
  previewTime: -1,
  songLength: 8000,
  appears: {},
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
  return programTimeline(program, {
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
    appears: {},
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

/** What `withLayout` may make differently from the job's own time line. */
export interface RelayoutOptions {
  /** The play's facts, when the job is for another play than its time line is (the time line is then made new). */
  facts?: PlayFacts;
  /** Rules over those the job's main track shows (for example a failure card the job has none of). */
  rules?: Partial<TimelineRules>;
}

/**
 * `job` with its layout changed by `change`, and the element tracks (their clips, sounds, folders
 * and links) made again for the new layout over the same cards and play. For a job whose time line
 * has one play clip: the cards and the failure are read from the main track, which must come out
 * the same (in time) when made again. With `options.facts` the whole time line is made new.
 */
export function withLayout(
  job: Readonly<ExportJob>,
  change: (layout: ExportJob['look']['layout']) => void,
  options: RelayoutOptions = {},
): ExportJob {
  const copy = structuredClone(job) as ExportJob;
  change(copy.look.layout);
  const old = copy.timeline;
  const main = old.video.find((track) => track.id === 'main');
  if (main === undefined) throw new Error('The time line has no main track');
  const plays = main.clips.filter((clip) => clip.kind === 'gameplay');
  const play = plays[0];
  if (plays.length !== 1 || play?.kind !== 'gameplay') {
    throw new Error('Only a time line with one play clip can be laid out again');
  }
  const fail = main.clips.find((clip) => clip.kind === 'fail');
  const card = (scene: string): { enabled: boolean; duration: number } => {
    const clip = main.clips.find((entry) => entry.kind === 'scene' && entry.scene === scene);
    return clip?.kind === 'scene'
      ? { enabled: true, duration: clip.duration }
      : { enabled: false, duration: 5000 };
  };
  const music = old.audio.find((track) => track.id === 'card-music')?.clips ?? [];
  const rules: TimelineRules = {
    ...DEFAULT_TIMELINE_RULES,
    intro: {
      playerCard: card('playerCard'),
      beatmapCard: card('beatmapCard'),
      music: music.some((clip) => clip.start === 0) ? 'preview' : 'none',
    },
    outro: {
      results: card('results'),
      music: music.some((clip) => clip.id === 'results-music') ? 'continue' : 'none',
    },
    failure: {
      ...DEFAULT_TIMELINE_RULES.failure,
      style: fail?.kind === 'fail' ? fail.style : DEFAULT_TIMELINE_RULES.failure.style,
      effectMs: fail?.kind === 'fail' ? fail.duration : DEFAULT_TIMELINE_RULES.failure.effectMs,
      card: card('failCard'),
      continueToOutro: fail !== undefined && card('results').enabled,
    },
    hudContinuity: old.hudContinuity,
    ...options.rules,
  };
  const facts: PlayFacts = options.facts ?? {
    play: {
      start: play.inPoint,
      end: play.outPoint,
      failTime: fail === undefined ? null : play.outPoint,
      clockRate: old.clockRate,
    },
    previewTime: -1,
    songLength: 3_600_000,
    appears: {},
  };
  const fresh = buildEditTimeline({ rules, layout: copy.look.layout, tracks: null, facts });
  if (options.facts !== undefined) {
    copy.timeline = fresh;
    return copy;
  }
  const spans = (clips: readonly VideoClip[] | undefined): string[] =>
    (clips ?? []).map(
      (clip) => `${clip.kind}@${clip.start.toFixed(3)}-${clipEnd(clip, old.clockRate).toFixed(3)}`,
    );
  const freshMain = fresh.video.find((track) => track.id === 'main');
  if (spans(freshMain?.clips).join() !== spans(main.clips).join()) {
    throw new Error('The main track could not be made again from its own clips');
  }
  const structural = (id: string): boolean => !id.startsWith('element-');
  copy.timeline = {
    ...old,
    video: fresh.video.map((track) =>
      structural(track.id) ? (old.video.find((entry) => entry.id === track.id) ?? track) : track,
    ),
    audio: [
      ...old.audio.filter((track) => structural(track.id)),
      ...fresh.audio.filter((track) => !structural(track.id)),
    ],
    groups: fresh.groups,
    links: [
      ...old.links.filter((link) => !link.id.startsWith('link-element-')),
      ...fresh.links.filter((link) => link.id.startsWith('link-element-')),
    ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
  return copy;
}

/**
 * `job` with a cut at every join with a card (the default project crossfades there). For a test of
 * what a clip draws that is not about the transitions: a crossfade shows the clips beside a card
 * (their elements and the play's held frame) through the card, so a test that reads every frame of
 * a clip, or a clip's first frame, would read those instead.
 */
export function withoutCardTransitions(job: Readonly<ExportJob>): ExportJob {
  const copy = structuredClone(job) as ExportJob;
  for (const track of copy.timeline.video) {
    for (const clip of track.clips) {
      if ((clip.kind === 'gameplay' || clip.kind === 'scene') && clip.transitionIn !== null) {
        clip.transitionIn = { kind: 'cut' };
      }
    }
  }
  return copy;
}
