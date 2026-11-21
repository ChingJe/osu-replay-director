/**
 * The check for a newer version (`UpdateChannels` in `@ord/core`): asks GitHub for the latest
 * release of the project and tells whether it is newer than the running application. It sends
 * one request to `api.github.com` (the repository's address, the application's version as the
 * user agent, nothing else), at most once a day, and only while the user has not turned the check
 * off. Nothing is downloaded or installed. The state (the switch, when it last looked, what it
 * found, which version the user dismissed) is one small file in the application's settings
 * folder.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AvailableUpdate, UpdateStatus } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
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
/** Longest a request may take, ms. */
const REQUEST_TIMEOUT_MS = 10_000;
/** The largest answer read; a release is a few kilobytes. */
const MAX_ANSWER_BYTES = 512 * 1024;

/** The parts of `fetch` the check uses; the osu! API client's `FetchLike` fits. */
export type UpdateFetch = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}>;

/** What is kept between runs. */
interface StoredState {
  enabled: boolean;
  /** When an answer last came, ms since 1970. */
  checkedAt: number | null;
  /** When a request was last sent. */
  attemptedAt: number | null;
  /** Whether that request failed. */
  failed: boolean;
  latest: AvailableUpdate | null;
  dismissed: string | null;
}

/** The version of the state file; a file of another version is ignored. */
const STATE_VERSION = 1;

const DEFAULT_STATE: StoredState = {
  enabled: true,
  checkedAt: null,
  attemptedAt: null,
  failed: false,
  latest: null,
  dismissed: null,
};

const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** A release that is on the project's page, as stored; null for anything else. */
function parseAvailable(value: unknown): AvailableUpdate | null {
  if (!isRecord(value) || typeof value.version !== 'string' || typeof value.url !== 'string') {
    return null;
  }
  const version = parseReleaseVersion(value.version);
  if (version === null || !value.url.startsWith(`${RELEASES_URL}/`)) return null;
  return { version: formatReleaseVersion(version), url: value.url };
}

function parseState(text: string): StoredState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== STATE_VERSION) return null;
  return {
    enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_STATE.enabled,
    checkedAt: numberOrNull(parsed.checkedAt),
    attemptedAt: numberOrNull(parsed.attemptedAt),
    failed: parsed.failed === true,
    latest: parseAvailable(parsed.latest),
    dismissed: typeof parsed.dismissed === 'string' ? parsed.dismissed : null,
  };
}

/** The whole answer of `response`, or null when it is longer than {@link MAX_ANSWER_BYTES}. */
async function readAnswer(response: Awaited<ReturnType<UpdateFetch>>): Promise<string | null> {
  const length = Number(response.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(length) && length > MAX_ANSWER_BYTES) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_ANSWER_BYTES) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * The release a `releases/latest` answer names, or null when there is none (the project has
 * published nothing yet); throws when the answer is not one. The address is built from the tag,
 * never taken from the answer.
 */
function releaseOfAnswer(status: number, text: string | null): AvailableUpdate | null {
  if (status === 404) return null;
  if (status !== 200 || text === null) throw new Error(`the answer was ${status}`);
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || typeof parsed.tag_name !== 'string') {
    throw new Error('the answer names no release');
  }
  if (parsed.draft === true) return null;
  const version = parseReleaseVersion(parsed.tag_name);
  if (version === null) throw new Error('the release tag is not a version');
  return {
    version: formatReleaseVersion(version),
    url: `${RELEASES_URL}/tag/${encodeURIComponent(parsed.tag_name)}`,
  };
}

export interface UpdateService {
  /** What is known now; sends no request. */
  status(): Promise<UpdateStatus>;
  /** Looks for a newer version (see `updates.check`); never rejects because of the network. */
  check(manual: boolean): Promise<UpdateStatus>;
  configure(enabled: boolean): Promise<UpdateStatus>;
  dismiss(version: string): Promise<UpdateStatus>;
}

export interface UpdateServiceOptions {
  /** The state file. */
  file: string;
  /** The running application's version. */
  currentVersion: string;
  /** Sends the request; null where there is no release to compare with (development builds). */
  fetch: UpdateFetch | null;
  now?: () => number;
  /** Logs what went wrong (the request failed, the file could not be written). */
  log(message: string, error?: unknown): void;
}

export function createUpdateService(options: UpdateServiceOptions): UpdateService {
  const { file, currentVersion, fetch, log } = options;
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

  function statusOf(state: StoredState): UpdateStatus {
    const newer =
      state.latest !== null &&
      running !== null &&
      compareReleaseVersions(parseReleaseVersion(state.latest.version) ?? running, running) > 0;
    return {
      enabled: state.enabled,
      currentVersion,
      available: newer ? state.latest : null,
      dismissedVersion: state.dismissed,
      checkedAt: state.checkedAt,
      failed: state.failed,
      releasesUrl: RELEASES_URL,
    };
  }

  async function request(state: StoredState, send: UpdateFetch): Promise<void> {
    const attemptedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await send(LATEST_RELEASE_API_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': `osu-replay-director/${currentVersion}`,
        },
        signal: controller.signal,
      });
      const latest = releaseOfAnswer(response.status, await readAnswer(response));
      Object.assign(state, { attemptedAt, checkedAt: attemptedAt, failed: false, latest });
    } catch (error) {
      // Only the kind of failure is logged: a network error's message can name the address.
      const kind = error instanceof Error ? error.name : typeof error;
      log(
        `The update check failed (${kind}${error instanceof Error && error.name === 'Error' ? `: ${error.message}` : ''}).`,
      );
      Object.assign(state, { attemptedAt, failed: true });
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
    await save(state);
  }

  function due(state: StoredState): boolean {
    if (state.attemptedAt === null || state.attemptedAt > now()) return true;
    return now() - state.attemptedAt >= (state.failed ? RETRY_INTERVAL_MS : CHECK_INTERVAL_MS);
  }

  return {
    async status() {
      return statusOf(await load());
    },
    async check(manual) {
      const state = await load();
      if (fetch !== null && state.enabled && (manual || due(state))) {
        // A second call while one is under way waits for that one.
        checking ??= request(state, fetch).finally(() => {
          checking = null;
        });
        await checking;
      }
      return statusOf(state);
    },
    async configure(enabled) {
      const state = await load();
      state.enabled = enabled;
      await save(state);
      return statusOf(state);
    },
    async dismiss(version) {
      const state = await load();
      state.dismissed = version;
      await save(state);
      return statusOf(state);
    },
  };
}
