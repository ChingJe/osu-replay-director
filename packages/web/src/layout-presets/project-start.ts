/**
 * What a new project starts from: the built-in or saved layout preset chosen for it (see `selectedLayoutPreset`), as it is now
 * (a built-in preset, or the layout preset read from the library by its id), and not the look of any
 * project, so that what one project was edited into stays with that project. Nothing chosen, or
 * what was chosen gone: the default look, and the user is told (once: the choice is forgotten).
 *
 * A stored project is never started from a layout preset again: it keeps its own look and time line,
 * whatever becomes of the layout preset it was made with.
 */

import {
  SCENE_KINDS,
  defaultPresetTracks,
  legacyThemePaste,
  newThumbnailDesign,
  thumbnailWithSetValues,
  skinByName,
  withFollowedAccent,
} from '@ord/core';
import { withSkinIds } from '@ord/core/edit';
import type {
  ComponentTheme,
  LayoutPreset,
  LayoutPresetParts,
  SkinInfo,
  StoredLayoutPreset,
  ThumbnailDesign,
} from '@ord/core';
import {
  lookFromParts,
  missingElementSkinNotice,
  missingSkinNotice,
  skinNameIn,
  skinFromPartsOf,
  withModIconSkins,
} from './layout-preset-look.ts';
import { layoutPresetIdOf, layoutPresetKey, readLayoutPreset } from './layout-preset-library.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { forgetLayoutPreset, selectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { defaultLook, layoutPresetLook, withStart } from '../project/project.ts';
import { call } from '../ipc.ts';
import { playfieldSeed } from '../prefs/gameplay-look.ts';
import type { OpenedProject, SceneDefaults, Start } from '../project/project.ts';
import type { ProjectScenes } from '../playback/video-look.ts';

/** Reads the layout preset of the library with this id; null when the library has none. */
export type LayoutPresetSource = (id: string) => Promise<LayoutPreset | null>;

/** What a new project's look is made with besides the layout preset: the settings' scenes and theme. */
export interface StartInputs {
  readonly scenes: SceneDefaults;
  /** Whether the play is Auto's: only then the project has an Auto play (a replay's has none). */
  readonly autoPlay: boolean;
  /**
   * The settings now: the skin and gameplay look and the Auto play a new project takes, and the
   * accent and timeline rules.
   */
  readonly prefs: Pick<Prefs, 'export' | 'skinId' | 'playback' | 'showHit300' | 'auto'>;
}

/** The start of a project that starts from the default look, telling `notice` if there is one. */
function defaultStart(inputs: StartInputs, notice: string | null): Start {
  return { look: defaultLook(inputs.scenes), rules: null, tracks: null, notice };
}

/** What a holder of a theme takes of a layout preset of version 1 (see `legacyThemePaste`). */
function themedBy(
  parts: Readonly<LayoutPresetParts>,
): <T extends { theme: ComponentTheme }>(holder: T) => T {
  const theme = legacyThemePaste(parts)?.theme;
  return (holder) => (theme === undefined ? holder : { ...holder, theme: structuredClone(theme) });
}

/** The thumbnail a layout preset's parts give a new project: its own, else the default one themed. */
function thumbnailOfParts(parts: Readonly<LayoutPresetParts>): ThumbnailDesign {
  return (
    lookFromParts(parts).thumbnail ?? thumbnailWithSetValues(themedBy(parts)(newThumbnailDesign()))
  );
}

/**
 * What a layout preset's parts give a new project; the parts it lacks stay the default look's. A
 * theme that a layout preset of version 1 has for parts it lacks (see `LayoutPresetParts.theme`)
 * is the theme of those parts when it is used at all (see `legacyThemePaste`).
 */
function startFromLayoutPreset(
  id: string | null,
  layoutPreset: LayoutPreset,
  inputs: StartInputs,
): Start {
  const { parts } = layoutPreset;
  const theme = legacyThemePaste(parts)?.theme;
  const base = defaultLook(inputs.scenes);
  const themed = themedBy(parts);
  return {
    look: {
      ...base,
      ...lookFromParts(parts),
      thumbnail: thumbnailOfParts(parts),
      scenes:
        parts.scenes !== undefined
          ? structuredClone(parts.scenes)
          : (Object.fromEntries(
              SCENE_KINDS.map((kind) => [kind, base.scenes[kind].map(themed)]),
            ) as ProjectScenes),
      layoutPresetId: id,
    },
    rules: parts.timeline ?? null,
    tracks: parts.tracks ?? (theme === undefined ? null : defaultPresetTracks(theme)),
    notice: null,
    ...(parts.skin === undefined ? {} : { skin: parts.skin }),
    ...(parts.cursor === undefined ? {} : { cursor: parts.cursor }),
  };
}

/** What `selected` gives a new project: its start, and whether it is gone for good. */
export interface Resolved {
  readonly start: Start;
  /** The library has no such layout preset (or this version no such preset); false for a failed read. */
  readonly gone: boolean;
}

/** The start `selected` gives, once its layout preset (if it names one) has been read. */
async function startOf(
  selected: SelectedLayoutPreset,
  inputs: StartInputs,
  source: LayoutPresetSource,
): Promise<Resolved> {
  const label = selected.name === '' ? selected.id : selected.name;
  const gone = (what: string): Resolved => ({
    start: defaultStart(
      inputs,
      `${what} ‘${label}’ is not available (deleted or unreadable); the new project starts from Default`,
    ),
    gone: true,
  });
  const layoutPresetId = layoutPresetIdOf(selected.id);
  if (layoutPresetId === null) {
    const look = layoutPresetLook(selected.id);
    if (look === null) return gone('The layout preset');
    const base = defaultLook(inputs.scenes);
    return {
      start: {
        look: {
          ...base,
          scenes: look.scenes,
          // A preset with no thumbnail of its own leaves the default design: Arc's style in the Arc
          // theme, as for a project with no start.
          thumbnail: look.thumbnail ?? base.thumbnail,
          layoutPresetId: selected.id,
        },
        rules: null,
        tracks: look.tracks,
        notice: null,
      },
      gone: false,
    };
  }
  let layoutPreset: LayoutPreset | null;
  try {
    layoutPreset = await source(layoutPresetId);
  } catch (error) {
    const why = error instanceof Error ? error.message : 'unknown error';
    return {
      start: defaultStart(
        inputs,
        `The layout preset ‘${label}’ could not be read (${why}); the new project starts from Default`,
      ),
      gone: false,
    };
  }
  return layoutPreset === null
    ? gone('The layout preset')
    : { start: startFromLayoutPreset(selected.id, layoutPreset, inputs), gone: false };
}

/**
 * The thumbnail a new project starts with, as {@link startNewProject} gives it, when `selected` is
 * the layout preset chosen for new projects (null: none) and `presets` are the user's (null: not
 * read yet, so a layout preset of the user's gives the default design). The mod icons take the skins
 * of `skins` (null: not read, the skin names are dropped) and the classic theme the accent
 * `accent`.
 */
export function startThumbnailOf(
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
  skins: readonly SkinInfo[] | null,
  accent: string,
): ThumbnailDesign {
  let thumbnail = newThumbnailDesign();
  if (selected !== null && layoutPresetIdOf(selected.id) === null) {
    thumbnail = layoutPresetLook(selected.id)?.thumbnail ?? thumbnail;
  } else if (selected !== null) {
    const chosen = presets?.find((stored) => layoutPresetKey(stored.id) === selected.id);
    if (chosen !== undefined) thumbnail = thumbnailOfParts(chosen.layoutPreset.parts);
  }
  const iconed = withModIconSkins({ thumbnail }, skins).thumbnail!;
  return withFollowedAccent({ thumb: iconed }, accent).thumb!;
}

/** Where a new project starts from besides the choice: a layout preset given for it. */
export interface StartSources {
  readonly source: LayoutPresetSource;
  /**
   * A layout preset the project is made in on purpose (a command line job's): a new project starts
   * from it and the choice of the studio is not read.
   */
  readonly given?: LayoutPreset | undefined;
  /**
   * Whether a choice that is gone is forgotten once told. Only for a project the studio makes,
   * where the user sees the notice; a background job must not take the choice away unseen.
   */
  readonly forgetsGone?: boolean | undefined;
  /**
   * The skins of the library, to give the layout preset's skin part its skin by name. Without it
   * the skin part is not read and the clips start with the settings' skin. A caller that applies
   * the skin part to the project itself (the export page does, to a stored project too) leaves it
   * out so that the part is not applied twice. When the list cannot be read the clips start with
   * the settings' skin as well, and no notice is made about the skin.
   */
  readonly skins?: (() => Promise<readonly SkinInfo[]>) | undefined;
}

/** What a new project starts from: the layout preset given for it, else the one the user chose before. */
async function startedFrom(
  opened: OpenedProject,
  inputs: StartInputs,
  { source, given, forgetsGone }: StartSources,
): Promise<OpenedProject> {
  if (given !== undefined) return withStart(opened, startFromLayoutPreset(null, given, inputs));
  const selected = selectedLayoutPreset();
  if (selected === null) return opened;
  const resolved = await startOf(selected, inputs, source);
  if (resolved.gone && forgetsGone === true) forgetLayoutPreset();
  return withStart(opened, resolved.start);
}

/**
 * `opened` with what it starts from, when it is a new project: the layout preset given for it, else
 * the layout preset the user chose before, the skin and gameplay look and Auto's play of the
 * settings now (the layout preset's cursor instead of the settings' when it has one), and the
 * classic theme in the accent of the settings wherever the look has the classic theme. A stored
 * project is left as it is. A choice that is gone is told, and forgotten when `forgetsGone`.
 */
export async function startNewProject(
  opened: OpenedProject,
  inputs: StartInputs,
  sources: StartSources,
): Promise<OpenedProject> {
  if (opened.kept !== null) {
    // A stored project keeps its own Auto play. One that was stored without (it was not written
    // by a released version) takes the settings' once, and a replay's has none.
    const auto = inputs.autoPlay ? (opened.auto ?? structuredClone(inputs.prefs.auto)) : null;
    return { ...opened, auto };
  }
  const started = await startedFrom(opened, inputs, sources);
  let seed = playfieldSeed(inputs.prefs);
  let skipIntro = inputs.prefs.playback.skipIntro;
  let notice = started.notice;
  // The layout preset's skin part, when it has one, is what the clips start with (spec: the
  // preset's skin, else the settings').
  // The library's skins, read once for the skin part and the skins of the clips' mod icons.
  const listed = sources.skins === undefined ? null : sources.skins().catch((): null => null);
  const listSkins = async (): Promise<readonly SkinInfo[]> => {
    const skins = await listed;
    if (skins === null) throw new Error('The skins could not be listed.');
    return skins;
  };
  if (started.skin !== undefined && listed !== null) {
    // An unreadable list says nothing about the skin: the settings' skin stays, without a notice.
    const given = await skinFromPartsOf({ skin: started.skin }, listSkins);
    if (given !== null) {
      seed = given.skin.seed;
      skipIntro = given.skin.skipIntro;
      if (given.missingSkin !== null) {
        notice = [
          notice,
          `The skin “${given.missingSkin}” of the layout preset is not in the library: the default skin is used`,
        ]
          .filter((text) => text !== null)
          .join('; ');
      }
    }
  }
  // The clips' mod icons are of the skins of the names the layout preset has; a name the library
  // has no skin of is told once, its clips start with text badges.
  let tracks = started.tracks;
  const skinList = listed === null ? null : await listed;
  const missing: string[] = [];
  if (tracks !== null && skinList !== null) {
    const named = withSkinIds(tracks, (name) => skinByName(skinList, name)?.id ?? null);
    tracks = named.tracks;
    missing.push(...named.missing);
    // A skin element whose skin the library lacks starts with the skin the clips start with.
    for (const name of named.missingElements) {
      notice = [notice, missingElementSkinNotice(name, skinNameIn(skinList, seed.look.skinId))]
        .filter((text) => text !== null)
        .join('; ');
    }
  }
  // The cards' and the thumbnail's too (a layout preset names them as it names the clips'); with
  // no list of skins the names are dropped and nothing is told.
  const iconed = withModIconSkins(
    { scenes: started.look.scenes, thumbnail: started.look.thumbnail },
    skinList,
  );
  for (const name of iconed.missing) if (!missing.includes(name)) missing.push(name);
  for (const name of missing) {
    notice = [notice, missingSkinNotice(name)].filter((text) => text !== null).join('; ');
  }
  // Fixed here, once: a clip keeps the accent it starts with when the settings' accent changes.
  const themed = withFollowedAccent(
    {
      scenes: iconed.scenes!,
      thumb: iconed.thumbnail!,
      ...(tracks === null ? {} : { tracks }),
    },
    inputs.prefs.export.accent,
  );
  return {
    ...started,
    look: {
      ...started.look,
      scenes: themed.scenes!,
      thumbnail: themed.thumb!,
      skipIntro,
    },
    // Fixed here, once: an Auto project keeps the play it starts with when the settings change.
    // The layout preset's cursor part, when it has one, is the cursor (a replay's project drops it).
    auto: inputs.autoPlay
      ? structuredClone({
          ...inputs.prefs.auto,
          cursor: started.cursor?.auto ?? inputs.prefs.auto.cursor,
        })
      : null,
    tracks: themed.tracks ?? null,
    notice,
    // Every playfield and game sound clip of the new time line starts with the preset's skin part
    // or, without one, the player's choices, each its own copy.
    seed,
  };
}

/**
 * {@link startNewProject} for a project the studio makes: the layout preset is read from the library,
 * and a choice that is gone is forgotten once the user is told.
 */
export function startStudioProject(
  opened: OpenedProject,
  inputs: StartInputs,
): Promise<OpenedProject> {
  return startNewProject(opened, inputs, {
    source: readLayoutPreset,
    forgetsGone: true,
    skins: () => call('library.listSkins', {}),
  });
}
