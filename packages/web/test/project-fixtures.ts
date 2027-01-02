// Helpers of the tests of the studio's project: the facts of a play, a project loaded or made
// for it, and a studio state over it (its edits read the facts and a 60 fps frame).
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices, CLASSIC_THEME } from '@ord/core';
import { BUILTIN_STYLES } from '@ord/core';
import { applyEdit, buildEditTimeline, onePlay } from '@ord/core/edit';
import type { EditTimeline, ElementClipType, PlayFacts } from '@ord/core/edit';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { openProject as openStoredProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { LoadLook } from '../src/project/load-look.ts';
import type { OpenedProject, SceneDefaults, StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import type { LayoutRect } from '@ord/core';
import type { PlayerTiming } from '../src/playback/video-look.ts';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import { playerTiming } from '../src/studio/player-timing.ts';
import { lookOfOptions, withProjectAuto, withProjectLook } from '../src/play/project-look.ts';
import type { PlaybackOptions } from '../src/play/playback-types.ts';
import type { LoadStart, ProjectHost } from '../src/studio/versions/project-host.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

/**
 * What a project made with the default settings keeps besides its time line (the skin and gameplay
 * look are on its clips): its intro skip, and no Auto play (a replay's).
 */
export const SKIN_LOOK = { skipIntro: DEFAULT_PREFS.playback.skipIntro, auto: null };

/** The look a play loaded with the default settings has (what `ProjectHost.attach` is told). */
export const LOAD_LOOK: LoadLook = {
  skinId: DEFAULT_PREFS.skinId,
  ignoreBeatmapSkin: DEFAULT_PREFS.playback.ignoreBeatmapSkin,
  ignoreBeatmapColours: DEFAULT_PREFS.playback.ignoreBeatmapColours,
  skipIntro: DEFAULT_PREFS.playback.skipIntro,
  autoMods: [],
  others: [],
};

/**
 * What a load of the playback begun at `step` of the project's history (by default the step it is
 * at now) tells `ProjectHost.attach`: the look the project wants when the load ends is read from
 * the project then, as the loader reads it.
 */
export function loadStart(projects: ProjectHost, step: object | null = projects.step): LoadStart {
  return {
    step,
    // As the playback screen reads it: the options a playback is loaded with, made from the project.
    wanted: () => {
      const options = {
        target: { skinId: DEFAULT_PREFS.skinId },
        playback: DEFAULT_PREFS.playback,
        replay: projects.play.kind === 'auto' ? null : {},
        auto: DEFAULT_PREFS.auto,
      } as unknown as PlaybackOptions;
      return lookOfOptions(withProjectAuto(withProjectLook(options, projects.look), projects));
    },
  };
}

/** A play from -1 s to 9 s of a 60 s song, not failed, at the normal rate. */
export const FACTS: PlayFacts = {
  play: { start: -1000, end: 9000, failTime: null, clockRate: 1 },
  previewTime: -1,
  songLength: 60_000,
  appears: {},
};

const PLAYFIELD: LayoutRect = { x: 320, y: 90, width: 1280, height: 900 };

/** What the player reads of `timeline`, as it is at each ask, its playfield at `PLAYFIELD`. */
export function timingOf(
  timeline: () => EditTimeline,
  facts: PlayFacts = FACTS,
): { timing: PlayerTiming; plans: PlanSource; boxes: () => Map<string, LayoutRect> } {
  const boxes = (): Map<string, LayoutRect> => new Map([['playfield', PLAYFIELD]]);
  const state = {
    get timeline() {
      return timeline();
    },
  } as unknown as StudioState;
  const plans = new PlanSource({ state, facts: onePlay(facts), frameMs: () => 1000 / 60, boxes });
  return { timing: playerTiming({ state, plans }), plans, boxes };
}

/** The projects as the main process keeps them, by key: each as the JSON it was saved as. */
export type ProjectMemory = Map<string, unknown>;

export function projectMemory(): ProjectMemory {
  return new Map();
}

/** Keeps `project` under `key` in `store`, as a saved file would hold it. */
export function saveProject(key: string, project: unknown, store: ProjectMemory): void {
  store.set(key, JSON.parse(JSON.stringify(project)) as unknown);
}

/** The project of `key` in `store` (none: a new one), read as the studio reads it. */
export function openProject(
  key: string,
  scenes: SceneDefaults,
  store?: ProjectMemory | null,
): OpenedProject {
  return openStoredProject(scenes, store?.get(key) ?? null);
}

/** The project of `key` for the play `facts`, as the studio opens it. */
export function loadProject(
  key: string,
  scenes: SceneDefaults,
  store?: ProjectMemory | null,
  facts: PlayFacts = FACTS,
): StudioProject {
  return projectOf(openProject(key, scenes, store), LONG_INTRO_RULES, facts, PLAYER_DIM).project;
}

/** The time line of a new project on `tracks` (the default look) for `facts`. */
export function newTimeline(
  tracks: typeof DEFAULT_PRESET_TRACKS = DEFAULT_PRESET_TRACKS,
  facts: PlayFacts = FACTS,
): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: LONG_INTRO_RULES,
    tracks,
    facts,
    seed: playfieldSeed(DEFAULT_PREFS),
  });
}

/** What an edit context needs besides the play: the styles, and what a style change does to a box. */
export const STYLE_CONTEXT = {
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: playfieldSeed(DEFAULT_PREFS),
};

/** An edit context for `facts` on a 60 fps grid, with no media lengths and no drawn boxes. */
export function editContext(facts: PlayFacts = FACTS) {
  return {
    ...STYLE_CONTEXT,
    facts: onePlay(facts),
    frameMs: 1000 / 60,
    mediaLengths: new Map<string, number>(),
    resolvedRects: new Map(),
  };
}

/**
 * `timeline` with a clip of `type` added on a new track (as the studio's Add does), the file of a
 * picture or video as its `file` option (a hash). Gives the new clip's id too.
 */
export function withElement(
  timeline: EditTimeline,
  type: ElementClipType,
  file: string | null = null,
  at = 0,
): { timeline: EditTimeline; id: string } {
  const added = applyEdit(timeline, { op: 'addElement', type, at }, editContext());
  if (!added.ok) throw new Error(added.reason);
  const id = added.select![0]!;
  if (file === null) return { timeline: added.timeline, id };
  const set = applyEdit(
    added.timeline,
    { op: 'setLook', clips: [id], option: { key: 'file', value: file } },
    editContext(),
  );
  if (!set.ok) throw new Error(set.reason);
  return { timeline: set.timeline, id };
}

/** A studio state over `project`, editing for `facts`. */
export function newState(project: StudioProject, facts: PlayFacts = FACTS): StudioState {
  return new StudioState(project, () => ({
    ...STYLE_CONTEXT,
    facts: onePlay(facts),
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  }));
}

/** The player's dimming of the background in the settings, as a new project takes it. */
export const PLAYER_DIM = 0.7;
