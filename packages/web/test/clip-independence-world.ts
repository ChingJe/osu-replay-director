// What the independence test needs besides the time line: the project's own values, the settings that
// reach a drawing, and the edits that are not made on a clip, each as a function from one world
// to the world after it (see `PROJECT_EDITS`).
import { classicThemeWithAccent } from '@ord/core';
import type { ComponentTheme, GameplayLook, ThumbnailDesign } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type { AnyClip, EditContext, EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';

export interface World {
  timeline: EditTimeline;
  project: { theme: ComponentTheme | null } & Pick<StudioProject, 'skinId' | 'gameplay'>;
  prefs: Pick<Prefs, 'export' | 'auto'>;
  /** Whether the play is Auto's. */
  auto: boolean;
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

const gameplay =
  (change: (current: GameplayLook) => Partial<GameplayLook>): Applier =>
  (state) => ({
    state: {
      ...state,
      project: {
        ...state.project,
        gameplay: { ...state.project.gameplay, ...change(state.project.gameplay) },
      },
    },
    mayChange: [],
  });

const skin: Applier = (state) => ({
  state: { ...state, project: { ...state.project, skinId: 'library:another-skin' } },
  mayChange: [],
});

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
  'project:skin': skin,
  'topbar:skin': skin,
  'project:cursorSize': gameplay((now) => ({ cursorSize: now.cursorSize === 1.5 ? 1 : 1.5 })),
  'project:automaticCursorSize': gameplay((now) => ({
    automaticCursorSize: !now.automaticCursorSize,
  })),
  'project:hideHit300': gameplay((now) => ({ hideHit300: !now.hideHit300 })),
  'project:skipIntro': gameplay((now) => ({ skipIntro: !now.skipIntro })),
  'project:ignoreBeatmapSkin': gameplay((now) => ({ ignoreBeatmapSkin: !now.ignoreBeatmapSkin })),
  'project:ignoreBeatmapColours': gameplay((now) => ({
    ignoreBeatmapColours: !now.ignoreBeatmapColours,
  })),
  'project:ignoreBeatmapHitsounds': gameplay((now) => ({
    ignoreBeatmapHitsounds: !now.ignoreBeatmapHitsounds,
  })),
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
  'mixer:stems': (state, ctx) => {
    const track = state.timeline.audio.find((entry) => entry.id === OTHER_AUDIO_TRACK)!;
    return {
      state: {
        ...state,
        timeline: timelineEdit(state, ctx, [
          {
            op: 'setTrack',
            track: track.id,
            patch: { stems: { ...track.stems, musicDb: -6 } },
          },
        ]),
      },
      mayChange: [],
    };
  },
  'thumbnail:accent': (state) => ({
    state: { ...state, project: { ...state.project, theme: classicThemeWithAccent('#ff00ff') } },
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
      prefs: { ...state.prefs, auto: { ...state.prefs.auto, mods: [{ acronym: 'HR' }] } },
    },
    mayChange: [],
  }),
  'play:autoCursor': (state) => ({
    state: {
      ...state,
      prefs: {
        ...state.prefs,
        auto: { ...state.prefs.auto, cursor: { ...state.prefs.auto.cursor, style: 'lazer' } },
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
  'layoutPreset:apply':
    'Applying a layout preset replaces the clips it names with copies, once: nothing stays shared with the preset.',
};
