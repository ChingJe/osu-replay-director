// What the independence test needs besides the time line: the project's own values, the settings that
// reach a drawing, and the edits that are not made on a clip, each as a function from one world
// to the world after it (see `PROJECT_EDITS`).
import type { ThumbnailDesign } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type { AnyClip, EditContext, EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';

export interface World {
  timeline: EditTimeline;
  project: Pick<StudioProject, 'skipIntro' | 'auto'>;
  prefs: Pick<Prefs, 'export'>;
  thumbnail: ThumbnailDesign;
}

/** The two halves of the clip that the edits that are not made on a clip are tested beside. */
export interface Halves {
  a: AnyClip;
  b: AnyClip;
}

/**
 * The world after an edit, and what the edit is allowed to change: the clips whose picture it may
 * change (a track's switch changes what its own clips draw) and whether it may change the
 * thumbnail (an edit of the thumbnail itself).
 */
export interface Applied {
  state: World;
  mayChange: readonly string[];
  thumbnail?: true;
}

export type Applier = (state: World, ctx: EditContext, halves: Halves) => Applied;

function timelineEdit(state: World, ctx: EditContext, edits: TimelineEdit[]): EditTimeline {
  let timeline = state.timeline;
  for (const edit of edits) {
    const result = applyEdit(timeline, edit, ctx);
    if (!result.ok) throw new Error(`${edit.op}: ${result.reason}`);
    timeline = result.timeline;
  }
  return timeline;
}

/** The ids of the clips on track `id`. */
function clipsOnTrack(timeline: EditTimeline, id: string): string[] {
  const track = [...timeline.video, ...timeline.audio].find((entry) => entry.id === id)!;
  return track.clips.map((clip) => clip.id);
}

/** `timeline` beside a second play as long as the first, which no clip reads yet. */
export function withSecondPlay(timeline: EditTimeline): EditTimeline {
  const replay = { kind: 'replay', hash: 'b'.repeat(32) } as const;
  return { ...timeline, others: [{ play: 2, replay, playExtent: { ...timeline.playExtent } }] };
}

/** `timeline` with the clip `id` reading the second play, all that says so being on the clip. */
export function toSecondPlay(timeline: EditTimeline, id: string): EditTimeline {
  const result = structuredClone(timeline);
  for (const track of [...result.video, ...result.audio]) {
    for (const clip of track.clips) if (clip.id === id) Object.assign(clip, { play: 2 });
  }
  return result;
}

/** A track that is none of the two halves': the track panel's switches are tried on it. */
const OTHER_VIDEO_TRACK = 'keys';
const OTHER_AUDIO_TRACK = 'gameplay-audio';

const onTrack =
  (
    track: string,
    patch: Extract<TimelineEdit, { op: 'setTrack' }>['patch'],
    draws = false,
  ): Applier =>
  (state, ctx) => {
    const timeline = timelineEdit(state, ctx, [{ op: 'setTrack', track, patch }]);
    return { state: { ...state, timeline }, mayChange: draws ? clipsOnTrack(timeline, track) : [] };
  };

/** `change` made to the first transition of the other track (a new project has one on each end of its clips). */
const transition =
  (change: { kind?: 'dipToBlack'; durationMs?: number }): Applier =>
  (state, ctx) => {
    const track = state.timeline.video.find((entry) => entry.id === OTHER_VIDEO_TRACK)!;
    const changed = timelineEdit(state, ctx, [
      { op: 'setTransition', transition: track.transitions[0]!.id, patch: change },
    ]);
    return {
      state: { ...state, timeline: changed },
      mayChange: clipsOnTrack(changed, track.id),
    };
  };

export const PROJECT_APPLIERS: Readonly<Record<string, Applier | string>> = {
  'project:skipIntro': (state) => ({
    state: { ...state, project: { ...state.project, skipIntro: !state.project.skipIntro } },
    mayChange: [],
  }),
  'project:keepWebsite': (state) => ({
    state: {
      ...state,
      project: { ...state.project, website: { boards: [], avatars: [], pictures: [] } },
    },
    mayChange: [],
  }),
  'link:fadesLinked': (state, ctx) => ({
    state: {
      ...state,
      timeline: timelineEdit(state, ctx, [
        { op: 'setLinkFades', link: 'link-results', linked: false, from: 'results' },
      ]),
    },
    mayChange: [],
  }),
  'track:name': onTrack(OTHER_VIDEO_TRACK, { name: 'Renamed track' }),
  'track:locked': onTrack(OTHER_VIDEO_TRACK, { locked: true }),
  'track:disabled': onTrack(OTHER_VIDEO_TRACK, { disabled: true }, true),
  'track:muted': onTrack(OTHER_AUDIO_TRACK, { muted: true }),
  'track:volume': onTrack(OTHER_AUDIO_TRACK, { volumeDb: -6 }),
  'transition:kind': transition({ kind: 'dipToBlack' }),
  'transition:duration': transition({ durationMs: 800 }),
  'transition:align': (state, ctx, { a, b }) => {
    const track = state.timeline.video.find((entry) =>
      entry.clips.some((clip) => clip.id === b.id),
    )!;
    const timeline = timelineEdit(state, ctx, [
      {
        op: 'addTransition',
        track: track.id,
        kind: 'crossDissolve',
        durationMs: 500,
        at: { edge: 'join', left: a.id, right: b.id, align: 'center' },
      },
    ]);
    const added = timeline.video
      .find((entry) => entry.id === track.id)!
      .transitions.find((entry) => entry.at.edge === 'join')!;
    const changed = timelineEdit({ ...state, timeline }, ctx, [
      { op: 'setTransition', transition: added.id, patch: { align: 'end' } },
    ]);
    return { state: { ...state, timeline: changed }, mayChange: [b.id] };
  },
  'mixer:master': (state, ctx) => ({
    state: {
      ...state,
      timeline: timelineEdit(state, ctx, [{ op: 'setMaster', patch: { volumeDb: -6 } }]),
    },
    mayChange: [],
  }),
  'thumbnail:layers': (state) => ({
    state: {
      ...state,
      thumbnail: { ...state.thumbnail, styleHidden: !state.thumbnail.styleHidden },
    },
    mayChange: [],
    thumbnail: true,
  }),
  'thumbnail:youtube':
    'The YouTube title and description are text the project keeps; no clip and no thumbnail is drawn from them.',
  'play:autoMods': (state) => ({
    state: {
      ...state,
      project: { ...state.project, auto: { ...state.project.auto!, mods: [{ acronym: 'HR' }] } },
    },
    mayChange: [],
  }),
  'play:autoCursor': (state) => ({
    state: {
      ...state,
      project: {
        ...state.project,
        auto: {
          ...state.project.auto!,
          cursor: { ...state.project.auto!.cursor, style: 'lazer' },
        },
      },
    },
    mayChange: [],
  }),
  'settings:exportAccent': (state) => ({
    state: {
      ...state,
      prefs: { ...state.prefs, export: { ...state.prefs.export, accent: '#ff00ff' } },
    },
    mayChange: [],
  }),
  'settings:auto':
    'A new Auto project takes a copy of the settings’ mods and cursor when it is made, once; no project follows the settings afterwards.',
  'settings:skin':
    'A new video’s playfield and game sound clips each take a copy of the skin and gameplay settings when they are made, once; no clip follows the settings afterwards.',
  'layoutPreset:apply':
    'Applying a layout preset replaces the clips it names with copies, once: nothing stays shared with the preset.',
  'replays:skin-1': 'The skin is written to each clip of the first play, once: nothing is shared.',
  'replays:skin-2': 'The skin is written to each clip of the second play, once: nothing is shared.',
  'replays:swap': 'Each clip of either play is given its place on the other side, once.',
};
