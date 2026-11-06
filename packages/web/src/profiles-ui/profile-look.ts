/**
 * A style profile and what the application has: the parts of the look as it is now (the
 * studio's project, and the player's settings for what a project does not keep), and the look a
 * profile's parts give.
 *
 * A project keeps the layout, the theme, the scenes, the time line, the thumbnail and the YouTube
 * text; the skin and how the gameplay looks, Auto's cursor and the export settings with the music
 * and effect volumes are the player's settings, so applying a profile sets those there, as the
 * player's own menus do. What of a profile's part the application has no place for yet (the
 * default transition) is kept with the profile when the look is saved back to it.
 */

import {
  BUILTIN_STYLES,
  DEFAULT_SKIN_ID,
  PROFILE_FORMAT,
  PROFILE_FORMAT_VERSION,
  PROFILE_PARTS,
  builtinSceneLooks,
  classicThemeWithAccent,
  resolveLayout,
  resolveSceneLooks,
  profileWithParts,
  sameData,
  sceneChoices,
  skinByName,
} from '@ord/core';
import type { Profile, ProfileAsset, ProfileParts, SkinInfo } from '@ord/core';
import {
  applyTimelineRules,
  reconcileElementClips,
  timelineRulesOf,
  withProfileTracks,
  withoutProfileTracks,
} from '@ord/core/edit';
import type { EditContext, FailureStyle } from '@ord/core/edit';
import { gameplayLook } from '../export/build-job.ts';
import { projectScenes, projectTheme } from '../playback/video-look.ts';
import type { ProjectScenes } from '../playback/video-look.ts';
import type { Prefs } from '../prefs.ts';
import { layingNotes } from '../studio/project.ts';
import type { StudioProject } from '../studio/project.ts';

/** What of the application makes the look: the project, the settings and the skin's name. */
export interface LookSources {
  readonly project: Pick<
    StudioProject,
    'layout' | 'theme' | 'scenes' | 'timeline' | 'thumbnail' | 'youtube'
  >;
  readonly prefs: Pick<Prefs, 'playback' | 'showHit300' | 'auto' | 'export' | 'volume'>;
  /** The name of the skin the video is drawn with; null when it is not known (yet). */
  readonly skinName: string | null;
}

/**
 * Every part of the look as it is now (the skin only when its name is known). `base`, the
 * profile the look is saved to, gives what the application keeps no setting of: the default
 * transition.
 */
export function currentParts(sources: LookSources, base: ProfileParts = {}): ProfileParts {
  const { project, prefs, skinName } = sources;
  const parts: ProfileParts = structuredClone({
    layout: project.layout,
    theme: projectTheme(project, prefs),
    scenes: resolveSceneLooks(projectScenes(project), BUILTIN_STYLES).scenes,
    timeline: timelineRulesOf(project.timeline, {
      ...prefs.export.timeline,
      ...(base.timeline === undefined ? {} : { transition: base.timeline.transition }),
    }),
    cursor: { auto: prefs.auto.cursor },
    export: {
      video: prefs.export.video,
      audio: { music: prefs.volume.music, effects: prefs.volume.effects, ...prefs.export.audio },
      fileNameTemplate: prefs.export.output.fileNameTemplate,
    },
    thumb: project.thumbnail,
    youtube: project.youtube,
  });
  if (skinName !== null) parts.skin = { name: skinName, gameplay: gameplayLook(prefs) };
  return orderedParts(parts);
}

/** `parts` in the order of the parts, as a profile lists them. */
export function orderedParts(parts: ProfileParts): ProfileParts {
  return Object.fromEntries(
    PROFILE_PARTS.filter((part) => Object.hasOwn(parts, part)).map((part) => [part, parts[part]]),
  ) as ProfileParts;
}

/**
 * The scenes of a project from a profile's: each one's style and options; the failure card is
 * left to follow the failure effect (of style `failStyle`) when it is that effect's own card (as
 * a project keeps it).
 */
export function projectScenesOf(
  scenes: NonNullable<ProfileParts['scenes']>,
  failStyle: FailureStyle,
): ProjectScenes {
  const choices = sceneChoices(resolveSceneLooks(sceneChoices(scenes), BUILTIN_STYLES).scenes);
  const effectCard = builtinSceneLooks({ align: 'center' }, failStyle).failCard;
  const follows =
    choices.failCard.styleId === effectCard.styleId &&
    sameData(choices.failCard.options, effectCard.options);
  return { ...choices, failCard: follows ? null : choices.failCard };
}

/** The part of a project's look, besides its scenes, that a profile's parts give. */
export type LookFromParts = Partial<
  Pick<StudioProject, 'layout' | 'theme' | 'thumbnail' | 'youtube'>
>;

/**
 * The layout, theme (none of its own when it is the classic theme with the settings' accent),
 * thumbnail and YouTube text that `parts` give; nothing for a part it does not have. Shared by
 * applying a profile to a project and by a new project starting from one.
 */
export function lookFromParts(
  parts: Readonly<ProfileParts>,
  prefs: Pick<Prefs, 'export'>,
): LookFromParts {
  const look: LookFromParts = {};
  if (parts.layout !== undefined) {
    look.layout = resolveLayout(structuredClone(parts.layout), BUILTIN_STYLES).layout;
  }
  if (parts.theme !== undefined) {
    const classic = classicThemeWithAccent(prefs.export.scenes.accent);
    look.theme = sameData(parts.theme, classic) ? null : structuredClone(parts.theme);
  }
  if (parts.thumb !== undefined) look.thumbnail = structuredClone(parts.thumb);
  if (parts.youtube !== undefined) look.youtube = { ...parts.youtube };
  return look;
}

/**
 * What applying the parts of `parts` changes of `project`: the layout (the time line's element
 * clips follow it, `reconcileElementClips`; with the profile's tracks they are replaced by them,
 * the main track, the sound of the play and the cards and the user's cuts of the play staying),
 * the theme (none of its own when it is the classic theme with the settings' accent), the scenes, the
 * time line's cards, failure screen, HUD across cuts and music, the thumbnail (whose data it
 * shows stays the project's) and the YouTube text.
 */
export function projectFromParts(
  parts: Readonly<ProfileParts>,
  project: Pick<StudioProject, 'timeline' | 'layout'>,
  prefs: Pick<Prefs, 'export'>,
  context: EditContext,
  warn: (message: string) => void = (message) => console.warn(message),
): Partial<StudioProject> {
  const change: Partial<StudioProject> = lookFromParts(parts, prefs);
  let timeline = project.timeline;
  const layout = change.layout ?? project.layout;
  if (parts.tracks !== undefined) {
    // The tracks of the profile come in place of the element and sound tracks (below), so the
    // old ones are taken out first: they refer to the layout the project had.
    timeline = withoutProfileTracks(timeline);
  } else if (change.layout !== undefined) {
    timeline = reconcileElementClips(
      timeline,
      change.layout,
      project.layout,
      context.facts.appears,
    );
  }
  if (parts.timeline !== undefined) {
    const applied = applyTimelineRules(timeline, layout, parts.timeline, context);
    if (applied.ok) timeline = applied.timeline;
    else warn(`The profile's cards and failure screen were not applied: ${applied.reason}`);
  }
  if (parts.tracks !== undefined) {
    try {
      const laid = withProfileTracks(timeline, parts.tracks, layout, context.facts.appears);
      timeline = laid.timeline;
      for (const note of layingNotes(laid)) warn(note);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      // The cards and rules applied above stay; the elements, with the tracks that were to
      // replace the old ones, have the tracks a new time line gives them.
      const bare = { ...layout, elements: layout.elements.filter((e) => e.type === 'playfield') };
      timeline = reconcileElementClips(timeline, layout, bare, context.facts.appears);
      warn(
        `The profile's tracks were not applied (${error.message}); the elements have their default tracks.`,
      );
    }
  }
  if (timeline !== project.timeline) change.timeline = timeline;
  if (parts.scenes !== undefined) {
    // The failure card follows the effect the time line has now.
    const fail = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'fail');
    change.scenes = projectScenesOf(parts.scenes, fail?.kind === 'fail' ? fail.style : 'freeze');
  }
  return change;
}

/**
 * The settings with the parts of `parts` the settings keep: the skin (the library's of the
 * profile's skin name; the default skin when the library has none, then named by
 * `missingSkin`) and the gameplay look, Auto's cursor, and the export settings with the music
 * and effect volumes.
 */
export function prefsFromParts(
  parts: Readonly<ProfileParts>,
  prefs: Prefs,
  skins: readonly SkinInfo[],
): { prefs: Prefs; missingSkin: string | null } {
  let next = prefs;
  let missingSkin: string | null = null;
  if (parts.skin !== undefined) {
    const skin = skinByName(skins, parts.skin.name);
    if (skin === null) missingSkin = parts.skin.name;
    const look = parts.skin.gameplay;
    next = {
      ...next,
      skinId: skin?.id ?? DEFAULT_SKIN_ID,
      showHit300: !look.hideHit300,
      playback: {
        ...next.playback,
        backgroundDim: look.backgroundDim * 100,
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
        skipIntro: look.skipIntro,
        ignoreBeatmapHitsounds: look.ignoreBeatmapHitsounds,
        ignoreBeatmapColours: look.ignoreBeatmapColours,
        ignoreBeatmapSkin: look.ignoreBeatmapSkin,
      },
    };
  }
  if (parts.cursor !== undefined) {
    next = { ...next, auto: { ...next.auto, cursor: structuredClone(parts.cursor.auto) } };
  }
  if (parts.export !== undefined) {
    const { music, effects, ...mix } = parts.export.audio;
    next = {
      ...next,
      volume: { ...next.volume, music, effects },
      export: {
        ...next.export,
        video: structuredClone(parts.export.video),
        audio: mix,
        output: { ...next.export.output, fileNameTemplate: parts.export.fileNameTemplate },
      },
    };
  }
  return { prefs: next, missingSkin };
}

/**
 * `profile` with the look as it is now (`now`) in place of each part it has; a part the look
 * cannot give now (the skin, while the library's skins cannot be read or the skin is not among
 * them) stays as it was. Only the files its layout still uses stay listed (applying a profile
 * drops the options of styles this version does not have, and the files they named with them).
 */
export function profileSavedTo(
  profile: Readonly<Profile>,
  now: Readonly<ProfileParts>,
  assets: readonly ProfileAsset[] = [],
): Profile {
  const parts: ProfileParts = {};
  for (const part of PROFILE_PARTS) {
    const value = now[part] ?? profile.parts[part];
    if (Object.hasOwn(profile.parts, part) && value !== undefined) {
      (parts as Record<string, unknown>)[part] = value;
    }
  }
  // The files the look uses now, and those the profile had (for options this version drops).
  const listed = new Map(profile.assets.map((asset) => [asset.sha256, asset]));
  for (const asset of assets) listed.set(asset.sha256, asset);
  return profileWithParts({ ...profile, parts, assets: [...listed.values()] }, PROFILE_PARTS);
}

/**
 * A new profile called `name` of `parts` packing `assets` (the files its layout uses), made by
 * this version (`appVersion`) now.
 */
export function newProfile(
  name: string,
  parts: ProfileParts,
  appVersion: string,
  basePreset: string | null,
  assets: readonly ProfileAsset[] = [],
  now: Date = new Date(),
): Profile {
  return {
    format: PROFILE_FORMAT,
    version: PROFILE_FORMAT_VERSION,
    manifest: {
      name,
      author: '',
      createdAt: now.toISOString(),
      appVersion,
      description: null,
      basePreset,
    },
    parts,
    assets: assets.map((asset) => ({ ...asset })),
  };
}
