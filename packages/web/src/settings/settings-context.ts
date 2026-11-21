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
  StorageUsage,
  UpdateStatus,
} from '@ord/core';
import { el } from '../dom.ts';
import type { KeyChord } from '../keys/shortcuts.ts';
import type { Prefs } from '../prefs/prefs.ts';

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
  /** The settings opened over the screen; the function returned is called when they close. */
  opened(): () => void;
}

/** The answers of the main process the open settings keep (null until they come). */
export interface SettingsData {
  app: AppInfo | null;
  statuses: readonly LocalSourceStatus[] | null;
  location: LibraryLocation | null;
  /** Why the location could not be read; null when it could. */
  locationError: string | null;
  /**
   * What the last move left wrong until the app restarts (RESTART_REQUIRED, OLD_LIBRARY_LEFT);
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

export interface SliderConfig {
  readonly name: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  format(value: number): string;
  /** Every move of the slider. */
  onInput(value: number): void;
  /**
   * Called once with the function that shows a value set elsewhere on the slider (without
   * calling `onInput`), for a setting that also changes from outside the settings.
   */
  follow?(show: (value: number) => void): void;
}

/** A range slider with its value beside it (`data-setting-slider` for tests). */
export function slider(config: SliderConfig): HTMLElement {
  const input = el('input', {
    class: 'slider',
    attrs: {
      type: 'range',
      min: String(config.min),
      max: String(config.max),
      step: String(config.step),
      'aria-label': config.label,
      'data-setting-slider': config.name,
    },
  });
  const output = el('output', { class: 'setting-slider__value num' });
  const show = (value: number): void => {
    input.value = String(value);
    output.textContent = config.format(value);
    input.setAttribute('aria-valuetext', config.format(value));
    const share = ((value - config.min) / (config.max - config.min)) * 100;
    input.style.setProperty('--fill', `${share}%`);
  };
  input.addEventListener('input', () => {
    const value = Number(input.value);
    show(value);
    config.onInput(value);
  });
  show(config.value);
  config.follow?.(show);
  return el('div', { class: 'setting-slider' }, [input, output]);
}
