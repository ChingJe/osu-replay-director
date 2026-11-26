/**
 * What a new project starts from: the built-in or saved layout preset the user chose last, as it is now
 * (a built-in preset, or the layout preset read from the library by its id), and not the look of any
 * project, so that what one project was edited into stays with that project. Nothing chosen, or
 * what was chosen gone: the default look, and the user is told (once: the choice is forgotten).
 *
 * A stored project is never started from a layout preset again: it keeps its own look and time line,
 * whatever becomes of the layout preset it was made with.
 */

import type { LayoutPreset } from '@ord/core';
import { lookFromParts } from './layout-preset-look.ts';
import { layoutPresetIdOf, readLayoutPreset } from './layout-preset-library.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { forgetLayoutPreset, selectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { defaultLook, layoutPresetLook, skinOfPrefs, withStart } from '../project/project.ts';
import type { OpenedProject, SceneDefaults, Start } from '../project/project.ts';

/** Reads the layout preset of the library with this id; null when the library has none. */
export type LayoutPresetSource = (id: string) => Promise<LayoutPreset | null>;

/** What a new project's look is made with besides the layout preset: the settings' scenes and theme. */
export interface StartInputs {
  readonly scenes: SceneDefaults;
  /** The settings now: the skin and gameplay look a new project takes, and the accent and timeline rules. */
  readonly prefs: Pick<Prefs, 'export' | 'skinId' | 'playback' | 'showHit300'>;
}

/** The start of a project that starts from the default look, telling `notice` if there is one. */
function defaultStart(inputs: StartInputs, notice: string | null): Start {
  return { look: defaultLook(inputs.scenes), rules: null, tracks: null, notice };
}

/** What a layout preset's parts give a new project; the parts it lacks stay the default look's. */
export function startFromLayoutPreset(
  id: string | null,
  layoutPreset: LayoutPreset,
  inputs: StartInputs,
): Start {
  const { parts } = layoutPreset;
  const rules = parts.timeline ?? null;
  const base = defaultLook(inputs.scenes);
  return {
    look: {
      ...base,
      ...lookFromParts(parts, inputs.prefs),
      scenes: structuredClone(parts.scenes ?? base.scenes),
      layoutPresetId: id,
    },
    rules,
    tracks: parts.tracks ?? null,
    notice: null,
  };
}

/** What `selected` gives a new project: its start, and whether it is gone for good. */
export interface Resolved {
  readonly start: Start;
  /** The library has no such layout preset (or this version no such preset); false for a failed read. */
  readonly gone: boolean;
}

/** The start `selected` gives, once its layout preset (if it names one) has been read. */
export async function startOf(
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
    return {
      start: {
        look: {
          ...defaultLook(inputs.scenes),
          theme: look.theme,
          scenes: look.scenes,
          ...(look.thumbnail === null ? {} : { thumbnail: look.thumbnail }),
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
 * the layout preset the user chose before, and the skin and gameplay look of the settings now. A
 * stored project is left as it is, and so is a new project's look when no layout preset is chosen.
 * A choice that is gone is told, and forgotten when `forgetsGone`.
 */
export async function startNewProject(
  opened: OpenedProject,
  inputs: StartInputs,
  sources: StartSources,
): Promise<OpenedProject> {
  if (opened.kept !== null) return opened;
  const started = await startedFrom(opened, inputs, sources);
  return { ...started, look: { ...started.look, ...skinOfPrefs(inputs.prefs) } };
}

/**
 * {@link startNewProject} for a project the studio makes: the layout preset is read from the library,
 * and a choice that is gone is forgotten once the user is told.
 */
export function startStudioProject(
  opened: OpenedProject,
  inputs: StartInputs,
): Promise<OpenedProject> {
  return startNewProject(opened, inputs, { source: readLayoutPreset, forgetsGone: true });
}
