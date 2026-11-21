/**
 * The check for a newer version over IPC: the `updates.*` channels of `IpcContract` (see
 * `api.ts`). The application looks at the project's GitHub releases when it starts, at most once
 * a day, and the page tells the user when a newer version is out, with a link to its page. It
 * never downloads or installs anything. The check is the only connection the application makes
 * by itself besides the osu! API, and the user can turn it off.
 */

import type { EmptyRequest } from './api.ts';

/**
 * The key of the settings of this computer (`SettingsChannels`) that holds the user's choice to
 * have the application look for a newer version by itself: a boolean, on when absent. It is an
 * ordinary setting; the check's own state (when it last looked, what it found) is kept apart.
 */
export const UPDATE_CHECK_SETTING = 'updateCheck';

/** A release newer than the running version. */
export interface AvailableUpdate {
  /** The version without a leading `v`, e.g. `0.2.0`. */
  version: string;
  /** The release's page on GitHub (an https address built from the repository and the tag). */
  url: string;
}

/** The answer of every `updates.*` channel: what the check knows now. */
export interface UpdateStatus {
  /** Whether the application checks by itself (the {@link UPDATE_CHECK_SETTING}; on by default). */
  enabled: boolean;
  /** The version of the running application. */
  currentVersion: string;
  /** The newest release when it is newer than the running version; null otherwise. */
  available: AvailableUpdate | null;
  /** The version the user dismissed the notice of, so that it is not shown again; null if none. */
  dismissedVersion: string | null;
  /** When a check last got an answer, ms since 1970; null if none did yet. */
  checkedAt: number | null;
  /** Whether the latest attempt failed (offline, the site did not answer). */
  failed: boolean;
  /** The releases page of the project, for a link that does not depend on an answer. */
  releasesUrl: string;
}

export interface UpdateChannels {
  /** The state of the check, without sending a request. */
  'updates.status': { request: EmptyRequest; response: UpdateStatus };
  /**
   * Looks for a newer version. A check that is not `manual` (the one at start) sends no request
   * when the last attempt was within a day (an hour after a failure); a `manual` check (the
   * settings' "Check now") sends one unless the last attempt was within a minute. Neither sends
   * a request when the check is turned off, or in a build that has no release to compare with
   * (development). A failure is logged and shown only as `failed`.
   */
  'updates.check': { request: { manual: boolean }; response: UpdateStatus };
  /** Stops the notice of `version` from showing again. */
  'updates.dismiss': { request: { version: string }; response: UpdateStatus };
}

/** The names of {@link UpdateChannels}; `IPC_CHANNELS` includes them. */
export const UPDATE_IPC_CHANNELS = [
  'updates.status',
  'updates.check',
  'updates.dismiss',
] as const satisfies readonly (keyof UpdateChannels)[];
