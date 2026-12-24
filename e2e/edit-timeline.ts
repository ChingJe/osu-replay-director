/**
 * Edit time lines for the end-to-end tests of exports: the time line of the studio's choices
 * (`TimelinePlan`: cards, kept parts, the failure screen) for a play whose facts the
 * test knows, made as the page makes a job's (`bridgeTimeline`).
 */
import { DEFAULT_PLAYFIELD_SEED } from '@ord/core/edit';
import { CLASSIC_THEME, builtinSceneChoices } from '@ord/core';
import {
  BUILTIN_STYLES,
  defaultOptions,
  WEBSITE_SCORES,
  withScoresFrom,
} from '../packages/core/src/index.ts';
import type { AssetRef, ExportJob, LayoutRect, OptionValues } from '../packages/core/src/index.ts';
import { clipEnd, REPLAY_ELEMENT_TYPES } from '../packages/core/src/edit/clips.ts';
import { elementClipsOf } from '../packages/core/src/edit/element-look.ts';
import type {
  EditTimeline,
  ElementClip,
  ElementClipType,
  MediaAudioClip,
  VideoClip,
} from '../packages/core/src/edit/edit-timeline.ts';
import { editTimelineProblem } from '../packages/core/src/edit/check-edit-timeline.ts';
import {
  CLIP_DEFAULTS,
  restingTransform,
  videoTrack,
} from '../packages/core/src/edit/element-tracks.ts';
import { applyEdit } from '../packages/core/src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../packages/core/src/edit/ops/timeline-edit.ts';
import type { LayoutPresetTracks } from '../packages/core/src/edit/preset-tracks.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import { timelineOfPlan } from '../test-support/timeline-plan.ts';
import type { TimelinePlan } from '../test-support/timeline-plan.ts';
import type { FailureStyle } from '../packages/core/src/edit/play-facts.ts';
import type { SceneKind } from '../packages/core/src/scene-kinds.ts';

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
 * The edit time line of `program` for a play with `facts`, on the default look's tracks, at the
 * frame rate `job` is drawn at.
 */
export function editTimelineOf(
  program: Readonly<TimelinePlan>,
  job: Pick<ExportJob, 'look' | 'video'>,
  facts: PlayFacts = SYNTHETIC_FACTS,
  tracks?: Readonly<LayoutPresetTracks>,
): EditTimeline {
  return jobTimeline(
    timelineOfPlan(program, {
      ...(tracks === undefined ? {} : { tracks }),
      facts,
      frameMs: 1000 / job.video.fps,
    }),
  );
}

/** `timeline` as a job has it: the source of every leaderboard is named. */
export function jobTimeline(timeline: Readonly<EditTimeline>): EditTimeline {
  return withScoresFrom(timeline, WEBSITE_SCORES);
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

/** A clip of the structure (the cards, the kept parts of the play, the failure effect) as the tests look for what is where. */
export type ProgramClip =
  | { kind: 'scene'; scene: SceneKind; start: number; duration: number }
  | {
      kind: 'playfield';
      start: number;
      duration: number;
      from: number;
      to: number;
      segment: number;
    }
  | { kind: 'failEffect'; style: FailureStyle; start: number; duration: number; at: number };

/** The cards and the play (and its failure effect) of `timeline`, in the order of the video. */
function structureClipsOf(timeline: Readonly<EditTimeline>): VideoClip[] {
  return timeline.video
    .filter((track) => track.id === 'playfield' || track.id === 'cards')
    .flatMap((track) => track.clips)
    .sort((a, b) => a.start - b.start);
}

/**
 * The cards, the kept parts of the play and the failure effect of `timeline` as the former program
 * had them, for the tests that look for what is where in the video.
 */
export function programClipsOf(timeline: Readonly<EditTimeline>): ProgramClip[] {
  const clips: ProgramClip[] = [];
  let segment = 0;
  for (const clip of structureClipsOf(timeline)) {
    switch (clip.kind) {
      case 'scene':
        clips.push({
          kind: 'scene',
          scene: clip.scene,
          start: clip.start,
          duration: clip.duration,
        });
        break;
      case 'playfield':
        clips.push({
          kind: 'playfield',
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
              (c): c is Extract<ProgramClip, { kind: 'playfield' }> => c.kind === 'playfield',
            )?.to ?? 0,
        });
        break;
      case 'element':
        break;
    }
  }
  return clips;
}

/** The play's facts as the time line of `job` says them (one play clip; the fail effect follows it). */
function factsOfTimeline(timeline: Readonly<EditTimeline>): PlayFacts {
  const clips = timeline.video.flatMap((track) => track.clips);
  const play = clips.find((clip) => clip.kind === 'playfield');
  if (play?.kind !== 'playfield') throw new Error('The time line has no play clip');
  return {
    play: {
      start: play.inPoint,
      end: play.outPoint,
      failTime: clips.some((clip) => clip.kind === 'fail') ? play.outPoint : null,
      clockRate: timeline.clockRate,
    },
    previewTime: -1,
    songLength: 3_600_000,
    appears: {},
  };
}

/** What a test's edits of an export job's time line need: the built-in styles and no known files. */
function editContextOf(timeline: Readonly<EditTimeline>, job: Readonly<ExportJob>): EditContext {
  return {
    styles: BUILTIN_STYLES,
    boxOnStyleChange: () => 'keep',
    keepsAspect: () => false,
    fallbackTheme: CLASSIC_THEME,
    fallbackSkin: DEFAULT_PLAYFIELD_SEED,
    facts: factsOfTimeline(timeline),
    frameMs: 1000 / job.video.fps,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  };
}

/** `job` with `edits` applied to its time line in order, as the studio applies them; throws when one is refused. */
function withEdits(job: Readonly<ExportJob>, ...edits: TimelineEdit[]): ExportJob {
  const copy = structuredClone(job) as ExportJob;
  for (const edit of edits) {
    const result = applyEdit(copy.timeline, edit, editContextOf(copy.timeline, copy));
    if (!result.ok) throw new Error(`${edit.op}: ${result.reason}`);
    copy.timeline = result.timeline;
  }
  return copy;
}

/** What `withPlacedMedia` puts: a picture or a video of `asset` over the whole play, with its sound. */
export interface PlacedFile {
  kind: 'picture' | 'video';
  asset: AssetRef;
  /** The box in the reference frame; null: the style's own place. */
  rect?: LayoutRect | null;
  /** Option values over the style's defaults. */
  options?: OptionValues;
  /** The sound tracks of the file to play (none: silent). */
  sounds?: readonly number[];
  /** File ms the clip starts at. */
  inPoint?: number;
}

/**
 * `job` with the file `file` placed on its time line as the Media tab does: a clip over the whole
 * play (a track of its own) and, for each of `file.sounds`, a linked sound clip. The file is
 * added to the job's assets.
 */
export function withPlacedMedia(job: Readonly<ExportJob>, file: PlacedFile): ExportJob {
  const { play, start } = (() => {
    const clip = job.timeline.video
      .flatMap((track) => track.clips)
      .find((entry) => entry.kind === 'playfield');
    if (clip?.kind !== 'playfield') throw new Error('The time line has no play clip');
    return { play: clip, start: clip.start };
  })();
  const duration = clipEnd(play, job.timeline.clockRate) - start;
  const placed = withEdits(job, {
    op: 'placeMedia',
    item: {
      kind: file.kind,
      asset: file.asset,
      rect: file.rect ?? null,
      options: file.options ?? {},
      inPoint: file.inPoint ?? 0,
      duration,
      sounds: (file.sounds ?? []).map((stream) => ({ stream })),
    },
    at: start,
    track: null,
    params: {
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      gameplayBackground: { dim: 0, blur: 0, colour: null },
    },
  });
  placed.look.assets = [
    ...placed.look.assets.filter((entry) => entry.sha256 !== file.asset.sha256),
    file.asset,
  ];
  return placed;
}

/** A clip of an element of the time line the tests make by hand. */
export interface JobElement {
  /** The track's id and name; the clip's id is `<id>-clip`. */
  id: string;
  type: ElementClipType;
  styleId: string;
  options: OptionValues;
  /** The box; null (the default): the style's own place. */
  rect?: LayoutRect | null;
  rotation?: number;
  opacity?: number;
  /** How long the clip lasts, video ms; the whole play when left out. */
  duration?: number;
}

/**
 * `job` with a track for each of `elements`, over every track of the time line, each with one
 * clip from the start of the play to its end (the replay-reading ones read the play).
 */
export function withElementClips(
  job: Readonly<ExportJob>,
  elements: readonly JobElement[],
): ExportJob {
  const copy = structuredClone(job) as ExportJob;
  const play = copy.timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'playfield');
  if (play?.kind !== 'playfield') throw new Error('The time line has no play clip');
  const whole = clipEnd(play, copy.timeline.clockRate) - play.start;
  for (const element of elements) {
    const transform = restingTransform(element.rect ?? null);
    transform.rotation.value = element.rotation ?? 0;
    transform.opacity.value = element.opacity ?? 1;
    const clip: ElementClip = {
      id: `${element.id}-clip`,
      kind: 'element',
      start: play.start,
      ...CLIP_DEFAULTS,
      type: element.type,
      styleId: element.styleId,
      theme: structuredClone(CLASSIC_THEME),
      // A job's options are all given: the ones left out take the style's defaults.
      options: {
        ...defaultOptions(BUILTIN_STYLES.get(element.styleId)?.options ?? []),
        ...element.options,
      },
      anchor: 'auto',
      duration: element.duration ?? whole,
      replay: REPLAY_ELEMENT_TYPES.includes(element.type) ? { inPoint: play.inPoint } : null,
      media: { inPoint: 0, speed: 1 },
      transform,
    };
    copy.timeline.video.push(videoTrack(element.id, element.id, [clip]));
  }
  copy.timeline = jobTimeline(copy.timeline);
  return copy;
}

/** Why the time line of `job` is not a valid one for an export of the application's own styles; null when it is. */
export function jobTimelineProblem(job: Readonly<ExportJob>): string | null {
  return editTimelineProblem(job.timeline, {
    looks: 'resolved',
    styles: BUILTIN_STYLES,
    assets: job.look.assets,
  });
}

/** The sound clips of the file linked to the video clip `clipId` (a video's sound), in audio track order. */
export function soundsOf(timeline: Readonly<EditTimeline>, clipId: string): MediaAudioClip[] {
  const link = timeline.links.find((entry) => entry.clips.includes(clipId));
  if (link === undefined) return [];
  return timeline.audio
    .flatMap((track) => track.clips)
    .filter(
      (clip): clip is MediaAudioClip => clip.kind === 'media' && link.clips.includes(clip.id),
    );
}

/**
 * `job` without the clips `ids` (and the sound clips linked to them), as deleting them leaves the
 * time line; the links left with one clip go.
 */
export function withoutClips(job: Readonly<ExportJob>, ids: ReadonlySet<string>): ExportJob {
  const copy = structuredClone(job) as ExportJob;
  const timeline = copy.timeline;
  const gone = new Set(ids);
  // A video clip's sound clips go with it (a sound clip alone goes without the picture).
  const sounds = new Set(timeline.audio.flatMap((track) => track.clips.map((clip) => clip.id)));
  for (const link of timeline.links) {
    if (link.clips.some((clip) => ids.has(clip) && !sounds.has(clip))) {
      for (const clip of link.clips) if (sounds.has(clip)) gone.add(clip);
    }
  }
  for (const track of timeline.video) track.clips = track.clips.filter((c) => !gone.has(c.id));
  for (const track of timeline.audio) track.clips = track.clips.filter((c) => !gone.has(c.id));
  timeline.links = timeline.links
    .map((link) => ({ ...link, clips: link.clips.filter((clip) => !gone.has(clip)) }))
    .filter((link) => link.clips.length >= 2);
  return copy;
}

/** What each element clip of `job` is drawn as, in time line order, without its id and times. */
export function elementLooksOf(job: Readonly<ExportJob>) {
  return elementClipsOf(job.timeline).map(({ type, styleId, options, transform, anchor }) => ({
    type,
    styleId,
    options,
    transform,
    anchor,
  }));
}
