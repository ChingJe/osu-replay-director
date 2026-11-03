/**
 * What a new project starts from: the preset or style profile the user chose last, as it is now
 * (a built-in preset, or the profile read from the library by its id), and not the look of any
 * project, so that what one project was edited into stays with that project. Nothing chosen, or
 * what was chosen gone: the default look, and the user is told (once: the choice is forgotten).
 *
 * A stored project is never started from a profile again: it keeps its own look and time line,
 * whatever becomes of the profile it was made with.
 */

import type { Profile } from '@ord/core';
import { lookFromParts, projectScenesOf } from '../profiles-ui/profile-look.ts';
import { profileIdOf, readProfile } from '../profiles-ui/profile-library.ts';
import type { Prefs } from '../prefs.ts';
import { defaultLook, forgetPreset, presetLook, selectedPreset, withStart } from './project.ts';
import type {
  OpenedProject,
  ProjectStorage,
  SceneDefaults,
  SelectedPreset,
  Start,
} from './project.ts';

/** Reads the profile of the library with this id; null when the library has none. */
export type ProfileSource = (id: string) => Promise<Profile | null>;

/** What a new project's look is made with besides the preset: the settings' scenes and theme. */
export interface StartInputs {
  readonly scenes: SceneDefaults;
  readonly prefs: Pick<Prefs, 'export'>;
}

/** The start of a project that starts from the default look, telling `notice` if there is one. */
function defaultStart(inputs: StartInputs, notice: string | null): Start {
  return { look: defaultLook(inputs.scenes), rules: null, tracks: null, notice };
}

/** What a profile's parts give a new project; the parts it lacks stay the default look's. */
export function startFromProfile(id: string | null, profile: Profile, inputs: StartInputs): Start {
  const { parts } = profile;
  const rules = parts.timeline ?? null;
  const base = defaultLook(inputs.scenes);
  return {
    look: {
      ...base,
      ...lookFromParts(parts, inputs.prefs),
      scenes:
        parts.scenes === undefined
          ? base.scenes
          : projectScenesOf(parts.scenes, (rules ?? inputs.prefs.export.timeline).failure.style),
      presetId: id,
      edited: false,
    },
    rules,
    tracks: parts.tracks ?? null,
    notice: null,
  };
}

/** What `selected` gives a new project: its start, and whether it is gone for good. */
export interface Resolved {
  readonly start: Start;
  /** The library has no such profile (or this version no such preset); false for a failed read. */
  readonly gone: boolean;
}

/** The start `selected` gives, once its profile (if it names one) has been read. */
export async function startOf(
  selected: SelectedPreset,
  inputs: StartInputs,
  source: ProfileSource,
): Promise<Resolved> {
  const label = selected.name === '' ? selected.id : selected.name;
  const gone = (what: string): Resolved => ({
    start: defaultStart(
      inputs,
      `${what} ‘${label}’ is not available (deleted or unreadable); the new project starts from Default`,
    ),
    gone: true,
  });
  const profileId = profileIdOf(selected.id);
  if (profileId === null) {
    const look = presetLook(selected.id);
    if (look === null) return gone('The preset');
    return {
      start: {
        look: { ...defaultLook(inputs.scenes), ...look, presetId: selected.id, edited: false },
        rules: null,
        tracks: null,
        notice: null,
      },
      gone: false,
    };
  }
  let profile: Profile | null;
  try {
    profile = await source(profileId);
  } catch (error) {
    const why = error instanceof Error ? error.message : 'unknown error';
    return {
      start: defaultStart(
        inputs,
        `The profile ‘${label}’ could not be read (${why}); the new project starts from Default`,
      ),
      gone: false,
    };
  }
  return profile === null
    ? gone('The profile')
    : { start: startFromProfile(selected.id, profile, inputs), gone: false };
}

/** Where a new project starts from besides the choice: a profile given for it, or the store. */
export interface StartSources {
  readonly source: ProfileSource;
  readonly store?: ProjectStorage | null;
  /**
   * A profile the project is made in on purpose (a command line job's): a new project starts
   * from it and the choice of the studio is not read.
   */
  readonly given?: Profile | undefined;
  /**
   * Whether a choice that is gone is forgotten once told. Only for a project the studio makes,
   * where the user sees the notice; a background job must not take the choice away unseen.
   */
  readonly forgetsGone?: boolean | undefined;
}

/**
 * `opened` with what it starts from, when it is a new project: the profile given for it, else
 * the preset the user chose before. A stored project, or no choice, leaves it as it is. A choice
 * that is gone is told, and forgotten when `forgetsGone`.
 */
export async function startNewProject(
  opened: OpenedProject,
  inputs: StartInputs,
  { source, store, given, forgetsGone }: StartSources,
): Promise<OpenedProject> {
  if (opened.kept !== null) return opened;
  if (given !== undefined) return withStart(opened, startFromProfile(null, given, inputs));
  const selected = selectedPreset(store);
  if (selected === null) return opened;
  const resolved = await startOf(selected, inputs, source);
  if (resolved.gone && forgetsGone === true) forgetPreset(store);
  return withStart(opened, resolved.start);
}

/**
 * {@link startNewProject} for a project the studio makes: the profile is read from the library,
 * and a choice that is gone is forgotten once the user is told.
 */
export function startStudioProject(
  opened: OpenedProject,
  inputs: StartInputs,
): Promise<OpenedProject> {
  return startNewProject(opened, inputs, { source: readProfile, forgetsGone: true });
}
