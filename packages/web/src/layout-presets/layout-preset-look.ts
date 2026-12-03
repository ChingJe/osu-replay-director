/**
 * A layout preset and what the application has: the parts of the look as it is now (the
 * studio's project, and the player's settings for what a project does not keep), and the look a
 * layout preset's parts give.
 *
 * A project keeps the theme, the look of new cards, the skin and how the gameplay looks, the time line (whose
 * element clips carry their own looks), the thumbnail and the YouTube text; Auto's cursor and the video export settings are the
 * player's settings, so applying a layout preset sets those there, as the player's own menus do.
 * No volume the user listens at is among them: the mix is the project's (the time line rules).
 */

import {
  DEFAULT_SKIN_ID,
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_PARTS,
  CLASSIC_THEME,
  classicThemeWithAccent,
  layoutPresetWithParts,
  packStyleIds,
  sameData,
  skinByName,
  withoutPlayValues,
} from '@ord/core';
import type {
  ComponentTheme,
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetParts,
  LayoutPresetStylePack,
  SkinInfo,
  ThumbnailDesign,
} from '@ord/core';
import {
  applyLayoutPresetScenes,
  applyLayoutPresetTracks,
  cardLooksOf,
  applyTimelineRules,
  layoutPresetTracksOf,
  timelineRulesOf,
  withPlaySide,
} from '@ord/core/edit';
import type { AppliedTracks } from '@ord/core/edit';
import type { EditContext } from '@ord/core/edit';
import { projectTheme } from '../playback/video-look.ts';
import type { ProjectScenes } from '../playback/video-look.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { cardBackgroundOf, layingNotes } from '../project/project.ts';
import type { StudioProject } from '../project/project.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';

/** What of the application makes the look: the project, the settings and the project's skin's name. */
export interface LookSources {
  readonly project: Pick<
    StudioProject,
    'theme' | 'scenes' | 'skinId' | 'gameplay' | 'timeline' | 'thumbnail' | 'youtube'
  >;
  readonly prefs: Pick<Prefs, 'auto' | 'export'>;
  /** The project's frame length, ms (the tracks' anchors are rounded to it). */
  readonly frameMs: number;
  /** The name of the skin the video is drawn with; null when it is not known (yet). */
  readonly skinName: string | null;
}

/**
 * Every part of the look as it is now (the skin only when its name is known). The tracks and the
 * cards' looks are what the clips name, a style of a removed pack included (as the project keeps
 * them until it is opened again): the preset keeps what the project says. Each kind of card has
 * the look of its first card; the project's own `scenes` is the look of a kind with no card.
 */
export function currentParts(sources: LookSources): LayoutPresetParts {
  const { project, prefs, skinName } = sources;
  const parts: LayoutPresetParts = structuredClone({
    theme: projectTheme(project, prefs),
    scenes: cardLooksOf(project.timeline, project.scenes),
    timeline: timelineRulesOf(project.timeline, prefs.export.timeline),
    tracks: layoutPresetTracksOf(project.timeline, sources.frameMs),
    cursor: { auto: prefs.auto.cursor },
    export: {
      video: prefs.export.video,
      fileNameTemplate: prefs.export.output.fileNameTemplate,
    },
    thumb: withoutPlayValues(project.thumbnail),
    youtube: project.youtube,
  });
  if (skinName !== null) parts.skin = { name: skinName, gameplay: project.gameplay };
  return orderedParts(parts);
}

/** `parts` in the order of the parts, as a layout preset lists them. */
export function orderedParts(parts: LayoutPresetParts): LayoutPresetParts {
  return Object.fromEntries(
    LAYOUT_PRESET_PARTS.filter((part) => Object.hasOwn(parts, part)).map((part) => [
      part,
      parts[part],
    ]),
  ) as LayoutPresetParts;
}

/**
 * What a project takes from a layout preset just saved from it, to be one step: the layout preset
 * it is now made with (`layoutPresetId`, when given) and, when the saved `parts` have the cards'
 * look, that as the look of new cards (so that a card put in later is what was saved). Null when
 * that changes nothing.
 */
export function followingSaved(
  project: Pick<StudioProject, 'scenes'>,
  parts: Readonly<LayoutPresetParts>,
  layoutPresetId: string | null,
): Partial<StudioProject> | null {
  const change: Partial<StudioProject> = {};
  if (layoutPresetId !== null) change.layoutPresetId = layoutPresetId;
  if (parts.scenes !== undefined && !sameData(parts.scenes, project.scenes)) {
    change.scenes = structuredClone(parts.scenes);
  }
  return Object.keys(change).length > 0 ? change : null;
}

/**
 * Whether `theme` is the classic theme as the project shows it with the settings' `accent`: the
 * default classic theme (a layout preset made without choosing a colour, as the built-in ones) or
 * the classic theme in that accent. Such a theme is kept as none of its own, so the project follows
 * the settings' accent. The one rule of applying a layout preset and of comparing with it.
 */
function followsAccent(theme: Readonly<ComponentTheme>, accent: string): boolean {
  return sameData(theme, CLASSIC_THEME) || sameData(theme, classicThemeWithAccent(accent));
}

/**
 * `parts` as applying them would show the theme and the YouTube text: a theme that follows the
 * accent has the settings' accent, and a text that is an earlier default is today's. For
 * comparing the project's look with the layout preset's.
 */
export function partsAsApplied(
  parts: Readonly<LayoutPresetParts>,
  prefs: Pick<Prefs, 'export'>,
): Readonly<LayoutPresetParts> {
  const { theme } = parts;
  const shown: LayoutPresetParts = { ...parts };
  if (theme !== undefined && followsAccent(theme, prefs.export.accent)) {
    shown.theme = classicThemeWithAccent(prefs.export.accent);
  }
  return shown;
}

/** The part of a project's look, besides its scenes, that a layout preset's parts give. */
export type LookFromParts = Partial<Pick<StudioProject, 'theme' | 'thumbnail' | 'youtube'>>;

/**
 * The theme (none of its own when it is the classic theme with the settings' accent), thumbnail
 * and YouTube text that `parts` give; nothing for a part it does not have. The thumbnail has no
 * typed values but the project's own `fields` and `player` (a preset holds none). Shared by
 * applying a layout preset to a project and by a new project starting from one.
 */
export function lookFromParts(
  parts: Readonly<LayoutPresetParts>,
  prefs: Pick<Prefs, 'export'>,
  own: Pick<ThumbnailDesign, 'fields' | 'player'> = { fields: {} },
): LookFromParts {
  const look: LookFromParts = {};
  if (parts.theme !== undefined) {
    look.theme = followsAccent(parts.theme, prefs.export.accent)
      ? null
      : structuredClone(parts.theme);
  }
  // The values typed for one play are not a preset's; the project keeps its own (`fields` and
  // the player's avatar and country).
  if (parts.thumb !== undefined) {
    const thumbnail: ThumbnailDesign = {
      ...structuredClone(parts.thumb),
      fields: structuredClone(own.fields),
    };
    if (own.player !== undefined) thumbnail.player = structuredClone(own.player);
    look.thumbnail = thumbnail;
  }
  if (parts.youtube !== undefined) look.youtube = { ...parts.youtube };
  return look;
}

/** Applying a layout preset failed as a whole; the message is for the user and nothing was changed. */
export class LayoutPresetApplyError extends Error {}

/** Why a layout preset does not fit a time line, in words for the user. */
function plainReason(detail: string): string {
  const what = /\bkeys\b/.test(detail)
    ? 'the time line would have too many keyframes'
    : /\bwithin \d+\b/.test(detail)
      ? 'the time line would have too many tracks or clips'
      : 'it does not fit this time line';
  return `The layout preset could not be applied: ${what}.`;
}

/** What applying tracks did that the user is told, besides what could not be done (see `appliedNotes`). */
export function appliedNotes(
  applied: Pick<AppliedTracks, 'keptKeyframes' | 'added' | 'removed'>,
): string[] {
  const notes: string[] = [];
  const { keptKeyframes, added, removed } = applied;
  if (keptKeyframes > 0) {
    notes.push(
      `${keptKeyframes} clip${keptKeyframes === 1 ? '' : 's'} kept ${keptKeyframes === 1 ? 'its' : 'their'} keyframes`,
    );
  }
  const n = (count: number): string => `${count} track${count === 1 ? '' : 's'}`;
  if (added > 0 && removed > 0) notes.push(`${n(added)} added, ${removed} removed`);
  else if (added > 0) notes.push(`${n(added)} added`);
  else if (removed > 0) notes.push(`${n(removed)} removed`);
  return notes;
}

/**
 * What applying the parts of `parts` changes of `project`: the time line's element and sound
 * tracks when the layout preset has tracks (`applyLayoutPresetTracks`: the clips keep their times
 * and cuts and take the layout preset's look; the structure tracks, the sound of the play and the
 * cards and the user's cuts of the play stay; without a tracks part the elements are not touched),
 * the theme (none of its own when it is the classic theme with the settings' accent), the scenes,
 * the time line's cards, failure screen and music, the thumbnail (whose data it shows stays the
 * project's) and the YouTube text. Throws a `LayoutPresetApplyError`, having changed nothing, when the
 * tracks cannot be applied. `warn` is told what could not be done as the layout preset has
 * it; `inform`, what the tracks' application did (kept keyframes, tracks added and removed).
 */
export function projectFromParts(
  parts: Readonly<LayoutPresetParts>,
  project: Pick<StudioProject, 'timeline'> & Partial<Pick<StudioProject, 'thumbnail'>>,
  prefs: Pick<Prefs, 'export'>,
  context: EditContext,
  warn: (message: string) => void = (message) => console.warn(message),
  inform: (message: string) => void = () => {},
): Partial<StudioProject> {
  const change: Partial<StudioProject> = lookFromParts(parts, prefs, project.thumbnail);
  let timeline = project.timeline;
  let rulesApplied = false;
  if (parts.timeline !== undefined) {
    const applied = applyTimelineRules(timeline, parts.timeline, context);
    if (applied.ok) {
      timeline = applied.timeline;
      rulesApplied = true;
    } else {
      warn(`The layout preset's cards and failure screen were not applied: ${applied.reason}`);
    }
  }
  if (parts.tracks !== undefined) {
    try {
      const applied = applyLayoutPresetTracks(timeline, parts.tracks, {
        appears: context.facts.appears,
      });
      timeline = applied.timeline;
      // The tracks it added follow the cards as the play's picture does: the play's fades are
      // written again, from the layout preset's rules when they were applied, else from the
      // transitions the project's cards have now.
      const transitions =
        rulesApplied && parts.timeline !== undefined
          ? parts.timeline.transitions
          : timelineRulesOf(timeline, prefs.export.timeline).transitions;
      timeline = withPlaySide(timeline, transitions);
      for (const note of layingNotes(applied)) warn(note);
      for (const note of appliedNotes(applied)) inform(note);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      // Nothing is applied when a part cannot be: the caller changes nothing.
      throw new LayoutPresetApplyError(plainReason(error.message));
    }
  }
  if (parts.scenes !== undefined) {
    // Every card takes the layout preset's look of its kind, and so does the look of new cards.
    // The cards' backgrounds are clips: they start with what the new styles say, as a new project
    // in this look has them.
    const scenes = structuredClone(parts.scenes) as ProjectScenes;
    const restyled = applyLayoutPresetScenes(timeline, scenes, cardBackgroundOf);
    if (!sameData(restyled, timeline)) timeline = restyled;
    change.scenes = scenes;
  }
  if (timeline !== project.timeline) change.timeline = timeline;
  return change;
}

/**
 * The skin and gameplay look the skin part of `parts` gives a project (the library's skin of the
 * layout preset's skin name; the default skin when the library has none, then named by
 * `missingSkin`); null for a layout preset without a skin part.
 */
export function skinFromParts(
  parts: Readonly<LayoutPresetParts>,
  skins: readonly SkinInfo[],
): { skin: Pick<StudioProject, 'skinId' | 'gameplay'>; missingSkin: string | null } | null {
  if (parts.skin === undefined) return null;
  const skin = skinByName(skins, parts.skin.name);
  return {
    skin: { skinId: skin?.id ?? DEFAULT_SKIN_ID, gameplay: structuredClone(parts.skin.gameplay) },
    missingSkin: skin === null ? parts.skin.name : null,
  };
}

/**
 * The settings with the parts of `parts` the settings keep: Auto's cursor and the video export
 * settings.
 */
export function prefsFromParts(parts: Readonly<LayoutPresetParts>, prefs: Prefs): Prefs {
  let next = prefs;
  if (parts.cursor !== undefined) {
    next = { ...next, auto: { ...next.auto, cursor: structuredClone(parts.cursor.auto) } };
  }
  if (parts.export !== undefined) {
    next = {
      ...next,
      export: {
        ...next.export,
        video: structuredClone(parts.export.video),
        output: { ...next.export.output, fileNameTemplate: parts.export.fileNameTemplate },
      },
    };
  }
  return next;
}

/**
 * `layoutPreset` with the look as it is now (`now`) in place of each part it has; a part the look
 * cannot give now (the skin, while the library's skins cannot be read or the skin is not among
 * them) stays as it was. Only the files its layout still uses stay listed (applying a layout preset
 * drops the options of styles this version does not have, and the files they named with them).
 */
export function layoutPresetSavedTo(
  layoutPreset: Readonly<LayoutPreset>,
  now: Readonly<LayoutPresetParts>,
  assets: readonly LayoutPresetAsset[] = [],
): LayoutPreset {
  const parts: LayoutPresetParts = {};
  for (const part of LAYOUT_PRESET_PARTS) {
    const value = now[part] ?? layoutPreset.parts[part];
    if (Object.hasOwn(layoutPreset.parts, part) && value !== undefined) {
      (parts as Record<string, unknown>)[part] = value;
    }
  }
  // The files the look uses now, and those the layout preset had (for options this version drops).
  const listed = new Map(layoutPreset.assets.map((asset) => [asset.sha256, asset]));
  for (const asset of assets) listed.set(asset.sha256, asset);
  return layoutPresetWithParts(
    {
      ...layoutPreset,
      parts,
      assets: [...listed.values()],
      stylePacks: installedPacksUsedBy(parts),
    },
    LAYOUT_PRESET_PARTS,
  );
}

/** The installed packs the saved clips and scenes of `parts` use (a style that is not installed is left out). */
export function installedPacksUsedBy(parts: Readonly<LayoutPresetParts>): LayoutPresetStylePack[] {
  const used = packStyleIds(parts);
  return installedPacks()
    .filter((pack) => used.has(pack.manifest.id))
    .map((pack) => ({ id: pack.manifest.id, version: pack.manifest.version, sha256: pack.sha256 }));
}

/**
 * A new layout preset called `name` of `parts` packing `assets` (the files its layout uses), made by
 * this version (`appVersion`) now.
 */
export function newLayoutPreset(
  name: string,
  parts: LayoutPresetParts,
  appVersion: string,
  baseLayoutPreset: string | null,
  assets: readonly LayoutPresetAsset[] = [],
  now: Date = new Date(),
): LayoutPreset {
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name,
      author: '',
      createdAt: now.toISOString(),
      appVersion,
      description: null,
      baseLayoutPreset,
    },
    parts,
    assets: assets.map((asset) => ({ ...asset })),
    stylePacks: installedPacksUsedBy(parts),
  };
}
