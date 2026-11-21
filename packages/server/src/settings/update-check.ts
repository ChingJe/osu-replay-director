/**
 * The check for a newer version (`UpdateChannels` in `@ord/core`): asks GitHub for the latest
 * release of the project and tells whether it is newer than the running application. It sends
 * one request to `api.github.com` (the repository's address, the application's version as the
 * user agent, nothing else), at most once a day, and only while the user has not turned the check
 * off. Nothing is downloaded or installed.
 *
 * Two things are kept apart. The switch is an ordinary setting of this computer (the settings
 * store, `UPDATE_CHECK_SETTING`): a missing or unreadable file never turns it off for anyone, and
 * only a stored `false` does. The state of the check (when it last looked, what it found, which
 * version the user dismissed) is one small file in the application's settings folder that can be
 * lost without harm.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { UPDATE_CHECK_SETTING } from '@ord/core';
import type { AvailableUpdate, SettingsObject, UpdateStatus } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
import { sendRequest } from '../net/http.ts';
import type { AnswerLimits, FetchLike } from '../net/http.ts';
import {
  compareReleaseVersions,
  formatReleaseVersion,
  parseReleaseVersion,
} from './release-version.ts';

/** The project's repository on GitHub: the one place its address is written. */
export const RELEASE_REPOSITORY = { owner: 'ChingJe', name: 'osu-replay-director' } as const;

const repositoryUrl = `https://github.com/${RELEASE_REPOSITORY.owner}/${RELEASE_REPOSITORY.name}`;
/** The project's releases page. */
export const RELEASES_URL = `${repositoryUrl}/releases`;
/** The address of the latest published release (drafts and prereleases are not in it). */
export const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${RELEASE_REPOSITORY.owner}/${RELEASE_REPOSITORY.name}/releases/latest`;

/** How long after an attempt that got an answer the start-up check waits before asking again, ms. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** The same after a failed attempt, so that being offline at start does not silence a day. */
export const RETRY_INTERVAL_MS = 60 * 60 * 1000;
/** The shortest time between two attempts when the user asks ("Check now"), ms. */
export const MANUAL_INTERVAL_MS = 60 * 1000;
/** Longest a request may take, ms: the answer's last byte included. */
export const REQUEST_TIMEOUT_MS = 10_000;
/** The largest answer read; a release is a few kilobytes. */
const MAX_ANSWER_BYTES = 512 * 1024;

const LIMITS: AnswerLimits = {
  maxBytes: MAX_ANSWER_BYTES,
  tooLarge: 'GitHub gave an answer too large to read.',
  timeoutMs: REQUEST_TIMEOUT_MS,
  source: { logName: 'Update check', site: 'GitHub' },
};

/** What is kept between runs: the state of the check, not the switch. */
interface StoredState {
  /** When an answer last came, ms since 1970. */
  checkedAt: number | null;
  /** When a request was last sent. */
  attemptedAt: number | null;
  /** Whether that request failed. */
  failed: boolean;
  /** The tag of the latest release the project has published; null when it has none. */
  latestTag: string | null;
  dismissed: string | null;
}

/** The version of the state file; a file of another version is ignored. */
const STATE_VERSION = 1;

const DEFAULT_STATE: StoredState = {
  checkedAt: null,
  attemptedAt: null,
  failed: false,
  latestTag: null,
  dismissed: null,
};

const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** The release a tag names, with its page built from the tag; null when it is not a version. */
function releaseOfTag(tag: string): AvailableUpdate | null {
  const trimmed = tag.trim();
  const version = parseReleaseVersion(trimmed);
  if (version === null) return null;
  return {
    version: formatReleaseVersion(version),
    url: `${RELEASES_URL}/tag/${encodeURIComponent(trimmed)}`,
  };
}

function parseState(text: string): StoredState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== STATE_VERSION) return null;
  const tag = typeof parsed.latestTag === 'string' ? parsed.latestTag.trim() : null;
  return {
    checkedAt: numberOrNull(parsed.checkedAt),
    attemptedAt: numberOrNull(parsed.attemptedAt),
    failed: parsed.failed === true,
    latestTag: tag !== null && releaseOfTag(tag) !== null ? tag : null,
    dismissed: typeof parsed.dismissed === 'string' ? parsed.dismissed : null,
  };
}

/**
 * The tag of the release a `releases/latest` answer names, or null when there is none to report
 * (the project has published nothing yet, or the answer is a draft or a prerelease); throws
 * when the answer is not one.
 */
function tagOfAnswer(status: number, body: Uint8Array): string | null {
  if (status === 404) return null;
  if (status !== 200) throw new Error(`the answer was ${status}`);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
  if (!isRecord(parsed) || typeof parsed.tag_name !== 'string') {
    throw new Error('the answer names no release');
  }
  if (parsed.draft === true || parsed.prerelease === true) return null;
  const tag = parsed.tag_name.trim();
  if (releaseOfTag(tag) === null) throw new Error('the release tag is not a version');
  return tag;
}

/** Whether the settings of this computer have the check on: only a stored `false` turns it off. */
export function updateCheckEnabled(machineSettings: SettingsObject | null): boolean {
  return machineSettings?.[UPDATE_CHECK_SETTING] !== false;
}

export interface UpdateService {
  /** What is known now; sends no request. */
  status(): Promise<UpdateStatus>;
  /** Looks for a newer version (see `updates.check`); never rejects because of the network. */
  check(manual: boolean): Promise<UpdateStatus>;
  dismiss(version: string): Promise<UpdateStatus>;
}

export interface UpdateServiceOptions {
  /** The state file. */
  file: string;
  /** The running application's version. */
  currentVersion: string;
  /** Whether the user has the check on (the settings store, see {@link updateCheckEnabled}). */
  enabled(): Promise<boolean>;
  /** Sends the request; null where there is no release to compare with (development builds). */
  fetch: FetchLike | null;
  now?: () => number;
  /** Logs what went wrong (the request failed, the file could not be written). */
  log(message: string, error?: unknown): void;
}

export function createUpdateService(options: UpdateServiceOptions): UpdateService {
  const { file, currentVersion, enabled, fetch, log } = options;
  const now = options.now ?? Date.now;
  const running = parseReleaseVersion(currentVersion);
  let loaded: Promise<StoredState> | null = null;
  let checking: Promise<void> | null = null;
  // What is written is the latest state, one write after another.
  let writes: Promise<void> = Promise.resolve();

  function load(): Promise<StoredState> {
    loaded ??= readFile(file, 'utf8').then(
      (text) => {
        const state = parseState(text);
        if (state === null) log('The update check state could not be read; it starts again.');
        return state ?? { ...DEFAULT_STATE };
      },
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          log('The update check state could not be read; it starts again.', error);
        }
        return { ...DEFAULT_STATE };
      },
    );
    return loaded;
  }

  function save(state: StoredState): Promise<void> {
    const text = `${JSON.stringify({ version: STATE_VERSION, ...state }, null, 2)}\n`;
    writes = writes
      .then(async () => {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFileAtomic(file, text);
      })
      .catch((error: unknown) => log('The update check state could not be written.', error));
    return writes;
  }

  function statusOf(state: StoredState, on: boolean): UpdateStatus {
    const latest = state.latestTag === null ? null : releaseOfTag(state.latestTag);
    const newer =
      latest !== null &&
      running !== null &&
      compareReleaseVersions(parseReleaseVersion(latest.version) ?? running, running) > 0;
    return {
      enabled: on,
      currentVersion,
      available: newer ? latest : null,
      dismissedVersion: state.dismissed,
      checkedAt: state.checkedAt,
      failed: state.failed,
      releasesUrl: RELEASES_URL,
    };
  }

  async function request(state: StoredState, send: FetchLike): Promise<void> {
    const attemptedAt = now();
    try {
      const answer = await sendRequest(
        send,
        LATEST_RELEASE_API_URL,
        {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': `osu-replay-director/${currentVersion}`,
          },
        },
        'GET releases/latest',
        (message) => log(message),
        LIMITS,
      );
      const latestTag = tagOfAnswer(answer.status, answer.body);
      Object.assign(state, { attemptedAt, checkedAt: attemptedAt, failed: false, latestTag });
    } catch (error) {
      // Only the kind of failure is logged: a network error's message can name the address.
      const kind = error instanceof Error ? error.name : typeof error;
      log(`The update check failed (${kind}).`);
      Object.assign(state, { attemptedAt, failed: true });
    }
    await save(state);
  }

  function due(state: StoredState, manual: boolean): boolean {
    if (state.attemptedAt === null || state.attemptedAt > now()) return true;
    const since = now() - state.attemptedAt;
    if (manual) return since >= MANUAL_INTERVAL_MS;
    return since >= (state.failed ? RETRY_INTERVAL_MS : CHECK_INTERVAL_MS);
  }

  return {
    async status() {
      return statusOf(await load(), await enabled());
    },
    async check(manual) {
      const [state, on] = await Promise.all([load(), enabled()]);
      if (fetch !== null && on && due(state, manual)) {
        // A second call while one is under way waits for that one.
        checking ??= request(state, fetch).finally(() => {
          checking = null;
        });
        await checking;
      }
      return statusOf(state, on);
    },
    async dismiss(version) {
      const state = await load();
      state.dismissed = version;
      await save(state);
      return statusOf(state, await enabled());
    },
  };
}
