/**
 * What a style profile applied to a project gives the next new project: its saved tracks and
 * time line rules are laid out for the play that opens, as applied (see `Carry`).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCENE_STYLE, defaultLayout } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, profileTracksOf, savableTree } from '@ord/core/edit';
import type { PlayFacts, ProfileTracks, TimelineRules } from '@ord/core/edit';
import { projectFromParts } from '../src/profiles-ui/profile-look.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import {
  carryWithoutTracks,
  openProject,
  projectOf,
  saveProject,
  settingsScenes,
} from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

const SCENES = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });
const LONGER_FAILED: PlayFacts = {
  ...FACTS,
  play: { start: 0, end: 40_000, failTime: 30_000, clockRate: 1 },
};

/** The tracks of `base`, all ticked, as a profile saves them. */
function savedTracks(base: StudioProject): ProfileTracks {
  const entries = savableTree(base.timeline, base.layout);
  const tracks = entries.flatMap((entry) => entry.tracks);
  const saved = profileTracksOf({
    timeline: base.timeline,
    layout: base.layout,
    selection: {
      tracks: new Set(tracks.map((track) => track.id)),
      clips: new Set(tracks.flatMap((track) => track.clips.map((clip) => clip.id))),
    },
    keepKeyframes: true,
    context: newState(base).editContext(),
  });
  if (!saved.ok) throw new Error(saved.reason);
  return saved.tracks;
}

/** A project with its folder renamed (so that it is not what a new project makes), and the
 *  parts of a profile of its layout and tracks applied to another project. */
function applied(parts: (tracks: ProfileTracks) => Parameters<typeof projectFromParts>[0]) {
  const base = loadProject('replay:1', SCENES, memory());
  base.timeline.groups.find((group) => group.id === 'skin-hud')!.name = 'My HUD';
  const next = loadProject('replay:9', SCENES, memory());
  const change = projectFromParts(
    parts(savedTracks(base)),
    next,
    DEFAULT_PREFS,
    newState(next).editContext(),
  );
  return { ...next, ...change } as StudioProject;
}

function lastLookStore(project: StudioProject): Storage {
  const store = memory();
  saveProject('replay:1', project, store);
  return store;
}

describe('the tracks a new project is made with', () => {
  it('are those of the profile applied last, laid on the play that opens', () => {
    const project = applied((tracks) => ({ layout: defaultLayout(), tracks }));
    expect(project.carry?.tracks).not.toBeNull();
    const store = lastLookStore(project);
    const opened = openProject('replay:2', SCENES, store);
    const made = projectOf(opened, DEFAULT_TIMELINE_RULES, LONGER_FAILED);
    expect(made.origin).toBe('new');
    expect(made.notes).toEqual([]);
    // The folder the profile has, not the one a new time line would make.
    expect(made.project.timeline.groups.map((g) => g.name)).toContain('My HUD');
    const without = projectOf(
      openProject('replay:3', SCENES, memory()),
      DEFAULT_TIMELINE_RULES,
      LONGER_FAILED,
    );
    expect(without.project.timeline.groups.map((g) => g.name)).not.toContain('My HUD');
    // A clip over the whole play covers this play and its failure.
    const main = made.project.timeline.video.find((track) => track.id === 'main')!;
    const fail = main.clips.find((clip) => clip.kind === 'fail')!;
    const hud = made.project.timeline.video
      .filter((track) => track.group === 'skin-hud')
      .flatMap((track) => track.clips)[0]! as { start: number; duration: number };
    expect(hud.start + hud.duration).toBeCloseTo(
      fail.start + (fail as { duration: number }).duration,
      6,
    );
  });

  it('carry the profile’s time line rules, which lay out the cards', () => {
    const rules: TimelineRules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    rules.intro.playerCard.enabled = false;
    const project = applied((tracks) => ({ layout: defaultLayout(), tracks, timeline: rules }));
    const made = projectOf(
      openProject('replay:2', SCENES, lastLookStore(project)),
      DEFAULT_TIMELINE_RULES,
      FACTS,
    );
    const main = made.project.timeline.video.find((track) => track.id === 'main')!;
    expect(main.clips.some((clip) => clip.kind === 'scene' && clip.scene === 'playerCard')).toBe(
      false,
    );
  });

  it('say how many clips could not be placed, and leave them disabled', () => {
    const project = applied((tracks) => {
      const track = tracks.video.find((entry) => 'clips' in entry && entry.clips.length > 0)!;
      if ('clips' in track) {
        track.clips[0]!.timing = {
          start: { to: 'sceneStart', scene: 'failCard', offset: 100 },
          end: { duration: 1000 },
        };
      }
      return { layout: defaultLayout(), tracks };
    });
    const made = projectOf(
      openProject('replay:2', SCENES, lastLookStore(project)),
      DEFAULT_TIMELINE_RULES,
      FACTS,
    );
    expect(made.notes).toEqual(['1 clip could not be placed and is disabled']);
    expect(
      made.project.timeline.video.flatMap((t) => t.clips).filter((c) => c.disabled),
    ).toHaveLength(1);
  });

  it('are taken away by a layout applied without tracks, rules stay', () => {
    const withTracks = applied((tracks) => ({ layout: defaultLayout(), tracks }));
    expect(withTracks.carry?.tracks).not.toBeNull();
    const after = projectFromParts(
      { layout: defaultLayout(), timeline: DEFAULT_TIMELINE_RULES as TimelineRules },
      withTracks,
      DEFAULT_PREFS,
      newState(withTracks).editContext(),
    );
    expect(after.carry).toEqual({ tracks: null, rules: DEFAULT_TIMELINE_RULES });
  });

  it('stay, less the clips of an element taken out of the layout, which are said to be left out', () => {
    const project = applied((tracks) => ({ layout: defaultLayout(), tracks }));
    const store = lastLookStore(project);
    const raw = JSON.parse(store.getItem('ord.projects')!);
    // The element of the first saved clip is taken out of the layout after the profile was applied.
    const stored = raw.last;
    const saved = stored.carry.tracks.video.find((t: { clips?: unknown[] }) => t.clips?.length);
    const gone: string = saved.clips[0].elementId;
    stored.layout.elements = stored.layout.elements.filter(
      (element: { id: string }) => element.id !== gone,
    );
    store.setItem('ord.projects', JSON.stringify(raw));
    const opened = openProject('replay:2', SCENES, store);
    expect(opened.look.carry?.tracks).not.toBeNull();
    const made = projectOf(opened, DEFAULT_TIMELINE_RULES, FACTS);
    expect(made.notes).toEqual(['1 clip was left out: the layout does not have its element']);
    const clips = made.project.timeline.video.flatMap((track) => track.clips);
    expect(clips.some((clip) => clip.kind === 'element' && clip.elementId === gone)).toBe(false);
    // The rest of the tracks are there, in the profile's folder.
    expect(made.project.timeline.groups.map((g) => g.name)).toContain('My HUD');
  });

  it('are not held to the layout when read, only to their shape', () => {
    const project = applied((tracks) => ({ layout: defaultLayout(), tracks }));
    const store = lastLookStore(project);
    const raw = JSON.parse(store.getItem('ord.projects')!);
    raw.last.carry.tracks.video = 'not a list';
    store.setItem('ord.projects', JSON.stringify(raw));
    expect(openProject('replay:2', SCENES, store).look.carry).toBeNull();
  });

  it('lose only the tracks when a built-in preset (a layout alone) is applied', () => {
    expect(carryWithoutTracks(null)).toBeNull();
    expect(carryWithoutTracks({ tracks: null, rules: null })).toBeNull();
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    const project = applied((tracks) => ({ layout: defaultLayout(), tracks, timeline: rules }));
    expect(project.carry?.tracks).not.toBeNull();
    expect(carryWithoutTracks(project.carry)).toEqual({ tracks: null, rules });
  });

  it('start from the rules of the settings when nothing is carried', () => {
    const made = projectOf(
      openProject('replay:2', SCENES, memory()),
      DEFAULT_TIMELINE_RULES,
      FACTS,
    );
    expect(made.notes).toEqual([]);
    expect(made.project.carry).toBeNull();
  });
});
