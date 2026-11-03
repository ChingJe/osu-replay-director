/**
 * What a new project starts from: the preset or style profile the user chose last, as it is now
 * (a built-in preset, or the profile read from the library by its id), and not the look of any
 * project, so that what one project was edited into stays with that project. Nothing chosen, or
 * what was chosen gone: the default look, and the user is told.
 *
 * A stored project is never started from a profile again: it keeps its own look and time line,
 * whatever becomes of the profile it was made with.
 */

import type { Profile } from '@ord/core';
import { lookFromParts, projectScenesOf } from '../profiles-ui/profile-look.ts';
import { profileIdOf } from '../profiles-ui/profile-library.ts';
import type { Prefs } from '../prefs.ts';
import { defaultLook, presetLook, selectedPreset, withStart } from './project.ts';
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
function startFromProfile(id: string, profile: Profile, inputs: StartInputs): Start {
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

/** The start `selected` gives, once its profile (if it names one) has been read. */
export async function startOf(
  selected: SelectedPreset,
  inputs: StartInputs,
  source: ProfileSource,
): Promise<Start> {
  const label = selected.name === '' ? selected.id : selected.name;
  const gone = (what: string): Start =>
    defaultStart(
      inputs,
      `${what} ‘${label}’ is not in the library any more; the new project starts from Default`,
    );
  const profileId = profileIdOf(selected.id);
  if (profileId === null) {
    const look = presetLook(selected.id);
    if (look === null) return gone('The preset');
    return {
      look: { ...defaultLook(inputs.scenes), ...look, presetId: selected.id, edited: false },
      rules: null,
      tracks: null,
      notice: null,
    };
  }
  let profile: Profile | null;
  try {
    profile = await source(profileId);
  } catch (error) {
    const why = error instanceof Error ? error.message : 'unknown error';
    return defaultStart(
      inputs,
      `The profile ‘${label}’ could not be read (${why}); the new project starts from Default`,
    );
  }
  return profile === null ? gone('The profile') : startFromProfile(selected.id, profile, inputs);
}

/**
 * `opened` with what it starts from, when it is a new project and the user has chosen a preset
 * before; a stored project, or no choice, leaves it as it is.
 */
export async function startNewProject(
  opened: OpenedProject,
  inputs: StartInputs,
  source: ProfileSource,
  store?: ProjectStorage | null,
): Promise<OpenedProject> {
  if (opened.kept !== null) return opened;
  const selected = selectedPreset(store);
  return selected === null ? opened : withStart(opened, await startOf(selected, inputs, source));
}
