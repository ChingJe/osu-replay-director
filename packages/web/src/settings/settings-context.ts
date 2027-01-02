/**
 * What the settings screen and the builders of its rows share: the owner of the page (the
 * prefs, and the screen behind the settings), the state that lives as long as the settings are
 * open (what the main process told them, the wizard's steps), and small builders of controls
 * every category uses.
 */

import type {
  AppInfo,
  FfmpegInfo,
  LibraryLocation,
  LocalSourceStatus,
  OsuApiStatus,
  PickedFolder,
  SkinInfo,
  SkinPresence,
  StorageUsage,
  StoredLayoutPreset,
  UpdateStatus,
} from '@ord/core';
import { el } from '../dom.ts';
import type { KeyChord } from '../keys/shortcuts.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { KeyStepsState } from './api-key-player.ts';

export interface TutorialEntry {
  readonly id: string;
  readonly name: string;
  /** One line for each step. */
  readonly steps: readonly string[];
  /** The step it was stopped at (the first is 1); null when it was neither done nor stopped. */
  readonly progress: 'done' | number | null;
}

/** What the page gives the settings (`setSettingsHost`). */
export interface SettingsHost {
  /** The prefs as they are now. */
  prefs(): Prefs;
  /** The settings changed the prefs: remember them and apply them to the screen behind. */
  setPrefs(prefs: Prefs): void;
  /**
   * Opens the dialog that moves the library to `start.target`, or back to the default folder
   * with `start.reset`. The screen behind stops reading library files while it moves (a
   * playback is left for the library) and lists the library again after. `onFinished` hears
   * the outcome: the new location, or null with what went wrong in `error`.
   */
  moveLibrary(
    start: { target: PickedFolder } | { reset: true },
    onFinished: (location: LibraryLocation | null, error?: unknown) => void,
  ): void;
  tutorials(): readonly TutorialEntry[];
  startTutorial(id: string, from: 'the beginning' | 'where it stopped'): void;
  /** The settings opened over the screen; the function returned is called when they close. */
  opened(): () => void;
}

/** What the open settings ask the main process for, by name. */
export type SettingsRequest =
  | 'app'
  | 'location'
  | 'updates'
  | 'usage'
  | 'media-library'
  | 'sources'
  | 'api'
  | 'skins'
  | 'layout-presets'
  | 'ffmpeg';

/** The answers of the main process the open settings keep (null until they come). */
export interface SettingsData {
  /** Why each request that failed did; asking again takes it out. */
  failures: Map<SettingsRequest, string>;
  app: AppInfo | null;
  statuses: readonly LocalSourceStatus[] | null;
  location: LibraryLocation | null;
  /**
   * What the last move left wrong (RESTART_REQUIRED until the app restarts, or OLD_LIBRARY_LEFT);
   * null otherwise.
   */
  moveProblem: { code: 'RESTART_REQUIRED' | 'OLD_LIBRARY_LEFT'; text: string } | null;
  usage: StorageUsage | null;
  /** How many files the media library lists and what they take on disk; null until read. */
  mediaLibrary: { files: number; bytes: number } | null;
  api: OsuApiStatus | null;
  /** The check for a newer version; null until read. */
  updates: UpdateStatus | null;
  ffmpeg: FfmpegInfo | null;
  /** Whether ffmpeg is being looked for or tested. */
  ffmpegBusy: boolean;
  skins: readonly SkinInfo[] | null;
  /** Where the skin chosen stands; null until it is asked for. */
  skinsFound: ReadonlyMap<string, SkinPresence> | null;
  /** The user's layout presets; null until read. */
  layoutPresets: readonly StoredLayoutPreset[] | null;
}

/** The osu! API wizard's progress, kept while the settings are open. */
export interface WizardState {
  step: 1 | 2 | 3;
  clientId: string;
  secret: string;
  showSecret: boolean;
  testing: boolean;
  /** The last test's result: null before one, else `ok` or the error's code and message. */
  result: { ok: true } | { ok: false; code: string; message: string } | null;
  /** The user chose to set the API up again while credentials are stored. */
  redo: boolean;
  /** Where the animation of the first step is; null to start it over. */
  keySteps: KeyStepsState | null;
  /** Stops the animation as last drawn; null while there is none. */
  endKeySteps: (() => void) | null;
}

/** The Keyboard shortcuts table's editing, kept while the settings are open. */
export interface ShortcutEditState {
  /** The row waiting for its new key; null when none is. */
  recording: string | null;
  /** A key pressed for `recording`'s row that clashes with other rows, waiting for a choice. */
  pending: { readonly id: string; readonly chord: KeyChord } | null;
  /** A key that was refused (with Ctrl, Alt or Meta), to say why. */
  refused: string | null;
}

/** What a row's builder can use. */
export interface SettingsContext {
  readonly host: SettingsHost;
  readonly data: SettingsData;
  readonly wizard: WizardState;
  readonly shortcuts: ShortcutEditState;
  /** The search's words (folded); empty when not searching. */
  readonly words: readonly string[];
  /** Ends when the settings close. */
  readonly signal: AbortSignal;
  prefs(): Prefs;
  /** Changes the prefs (applied and remembered at once). */
  update(patch: Partial<Prefs>): void;
  /** Builds the row `id` again (its data changed). */
  refreshRow(id: string): void;
  /** Builds every row shown again (rows appear or disappear). */
  refresh(): void;
  /** Tells the user what went wrong. */
  report(error: unknown): void;
}

/** A button of the settings: `btn` with `modifiers`, `data-action` for tests. */
export function actionButton(
  label: (Node | string)[] | string,
  action: string,
  onClick: () => void,
  modifiers = '',
): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: `btn btn--sm${modifiers ? ` ${modifiers}` : ''}`,
      attrs: { type: 'button', 'data-action': action },
    },
    typeof label === 'string' ? [label] : label,
  );
  button.addEventListener('click', onClick);
  return button;
}

/** A path on the user's computer, cut with an ellipsis (the whole path in its tooltip). */
export function pathText(path: string | null, placeholder = '—'): HTMLElement {
  const text = path ?? placeholder;
  return el('code', {
    class: `setting-path mono${path === null ? ' faint' : ''}`,
    text,
    attrs: { 'data-tip': text, 'data-field': 'path' },
  });
}

/** A status with a coloured dot: `ok` (success), `bad` (danger), `off` (neutral), `busy`. */
export function statusBadge(state: 'ok' | 'bad' | 'off' | 'busy', text: string): HTMLElement {
  return el(
    'span',
    { class: `setting-status setting-status--${state}`, attrs: { 'data-status': state } },
    [
      state === 'busy'
        ? el('span', { class: 'spinner' })
        : el('span', { class: 'setting-status__dot' }),
      text,
    ],
  );
}

/** Says in a row that what it shows could not be read. */
export function failureNote(failure: string): HTMLElement {
  return note('danger', [`This could not be read: ${failure}`]);
}

/** What stands in a row without its answer: a spinner, or why none came. */
export function pending(ctx: SettingsContext, request: SettingsRequest): HTMLElement {
  const failure = ctx.data.failures.get(request);
  return failure === undefined ? el('span', { class: 'spinner' }) : failureNote(failure);
}

/** A note under a setting: `warning` and `success` are coloured, `info` is plain. */
export function note(
  kind: 'info' | 'warning' | 'success' | 'danger',
  children: (Node | string)[],
): HTMLElement {
  return el(
    'div',
    { class: `setting-note setting-note--${kind}`, attrs: { 'data-note': kind } },
    children,
  );
}
