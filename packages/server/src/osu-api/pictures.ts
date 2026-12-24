/**
 * The pictures of the osu! website the application shows (players' profile pictures, profile
 * covers, badges, beatmaps' cover images), downloaded from the website's image hosts for the
 * leaderboard, the player info and the scenes (`osuApi.pictures`). Their addresses come with
 * the data in the API's answers (`OsuUserSummary.avatarUrl`, `OsuUser.coverUrl`, a badge's
 * `imageUrl`, `OsuScoreBeatmap.coverUrl`), so a picture costs no API request: the downloads send
 * no token and do not count towards the API's limit, but are still kept few at a time
 * ({@link CONCURRENT_DOWNLOADS}) and never repeated while kept.
 *
 * An address is fetched only when it is one of the website's pictures (`isWebsitePictureUrl`),
 * and so is every redirect followed (at most {@link MAX_REDIRECTS}), so that an answer cannot
 * make the application fetch other addresses. What comes back is never trusted: at most 2 MB (a
 * profile cover 4 MB: `websitePictureMaxBytes`), all of it (redirects too) within the time of an
 * API answer ({@link PICTURE_TIMEOUT_MS}), so that a host that stops answering part way holds no
 * download for longer, and a picture by the library's own checks (`checkImage`: its kind by its
 * bytes, its structure, the size limits), whatever its address or `Content-Type` say.
 *
 * A picture is kept in `folder` by the SHA-256 of its bytes (`<sha256>.<ext>`, served as
 * `ord://picture/<sha256>`), which is what an export job refers to it by, so that a video drawn
 * later draws the very picture the preview showed. The address it came from is remembered in
 * the API cache (kind `picture`), and so is an address the host does not have (404). Pictures
 * no play has asked for in two months are deleted when the application starts (`prune`), but
 * those an export job still draws.
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import {
  assetEntryName,
  isWebsitePictureUrl,
  SHA256_HEX,
  websitePictureKind,
  websitePictureMaxBytes,
} from '@ord/core';
import type { ImageType, PictureAnswer } from '@ord/core';
import { checkImage } from '../assets/image-check.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import type { ApiCache } from './cache.ts';
import { OSU_SOURCE, REQUEST_TIMEOUT_MS, httpError } from './http.ts';
import { sendRequest } from '../net/http.ts';
import type { AnswerLimits, FetchLike } from '../net/http.ts';
import { defaultSleep } from './rate-limit.ts';
import { isOpenAfter } from './time-limit.ts';

/** The time one picture's request may take: that of an API answer. */
const PICTURE_TIMEOUT_MS = REQUEST_TIMEOUT_MS;

/** What one picture's request may cost: the size its kind of picture may have, in the time of an API answer. */
function pictureLimits(url: string, timeoutMs: number): AnswerLimits {
  const kind = websitePictureKind(url);
  // Every address reaching here is a picture of the website (a redirect's target is checked
  // before it is followed): the fallback only keeps the type total.
  const maxBytes = websitePictureMaxBytes(kind ?? 'avatar');
  return {
    maxBytes,
    tooLarge: `The picture is larger than ${maxBytes / (1024 * 1024)} MB.`,
    timeoutMs,
    source: OSU_SOURCE,
  };
}

/**
 * Downloads under way at once, all requests together. A leaderboard can ask for 101 pictures and
 * the image host is no API (its answers cost no request of the limit), so eight run at once: a
 * reloaded leaderboard has its pictures in about half the time of four.
 */
const CONCURRENT_DOWNLOADS = 8;

/**
 * Downloads started per minute, all requests together. The pictures come from the website's
 * image host, not the API, so this is no API limit: a leaderboard asks for up to 101
 * avatars, and a user changing its filter a few times in a minute must not wait for a
 * window to move. The number only stops a runaway storm of requests (a loop, a page asking for
 * thousands of addresses); over it, downloads wait for the window.
 */
const MAX_DOWNLOADS_PER_MINUTE = 600;

/**
 * The longest a download waits for the per-minute limit; a picture that would wait longer fails
 * like one the network could not deliver (not downloaded, not remembered, logged).
 */
const MAX_DOWNLOAD_WAIT_MS = 120_000;

/** Bytes downloaded in one session (until the application restarts), all pictures together. */
const MAX_DOWNLOADED_BYTES = 512 * 1024 * 1024;

/** How long a picture nothing has asked for is kept. */
const UNUSED_PICTURE_DAYS = 60;

/** A kept picture's file name: its SHA-256 and its kind's extension. */
const PICTURE_FILE = /^([0-9a-f]{64})\.[a-z0-9]+$/;

const IMAGE_TYPES: ReadonlySet<unknown> = new Set<ImageType>(['png', 'jpeg', 'gif', 'webp']);

/** Redirects followed, each within the image host. */
const MAX_REDIRECTS = 2;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

const LABEL = 'GET picture';

/** A picture kept: its hash and kind (which name its file). */
interface KeptPicture {
  sha256: string;
  type: ImageType;
}

/** What the cache remembers of an address: its picture, or null when the host has none. */
type Remembered = KeptPicture | null;

/**
 * Deletes the picture files of `folder` unused for {@link UNUSED_PICTURE_DAYS} days, but those
 * `inUse` names by hash; how many were deleted. `inUse` is asked only when there is a folder.
 * With `renew`, a file it names counts as used at `now`.
 */
export async function removeUnusedPictures(
  folder: string,
  inUse: () => Promise<Iterable<string>>,
  now: number,
  { renew = false } = {},
): Promise<number> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    return 0;
  }
  const kept = new Set(await inUse());
  const before = now - UNUSED_PICTURE_DAYS * 24 * 3600_000;
  let removed = 0;
  for (const name of names) {
    const sha256 = PICTURE_FILE.exec(name)?.[1];
    if (sha256 === undefined) continue;
    const file = path.join(folder, name);
    if (kept.has(sha256)) {
      if (renew) await utimes(file, new Date(now), new Date(now)).catch(() => {});
      continue;
    }
    const info = await stat(file).catch(() => null);
    if (info === null || !info.isFile() || info.mtimeMs >= before) continue;
    await rm(file, { force: true });
    removed++;
  }
  return removed;
}

/** The name of the file a picture is kept in, in the store's folder. */
export function pictureFileName(picture: KeptPicture): string {
  return path.basename(assetEntryName(picture));
}

/** One request's downloads: those not started yet are given up once either is true. */
interface Batch {
  unreachable: boolean;
  /** Its caller waits no longer. */
  isOver: boolean;
}

interface Pending {
  readonly answer: Promise<PictureAnswer>;
  readonly askers: Batch[];
}

export interface PictureStoreOptions {
  /** Where the pictures are kept; created when the first is. */
  folder: string;
  /** Where the addresses are remembered (the API cache, so that clearing it clears both). */
  cache: ApiCache;
  fetch: FetchLike;
  /** Logs problems (never a picture's bytes). */
  log?: (message: string) => void;
  /** Ms from any start; must never go back, as the clock of the computer can. */
  now?: () => number;
  /** A timer by default. */
  sleep?: typeof defaultSleep;
  /** Downloads per minute; {@link MAX_DOWNLOADS_PER_MINUTE} by default. */
  maxPerMinute?: number;
  /** Bytes per session; {@link MAX_DOWNLOADED_BYTES} by default. */
  maxBytes?: number;
}

export class PictureStore {
  private readonly folder: string;
  private readonly cache: ApiCache;
  private readonly fetch: FetchLike;
  private readonly log: (message: string) => void;
  /** Pictures being looked up or downloaded, by address: asked twice, fetched once. */
  private readonly pending = new Map<string, Pending>();
  private readonly now: () => number;
  private readonly sleep: typeof defaultSleep;
  private readonly maxPerMinute: number;
  private readonly maxBytes: number;
  /** When the downloads of the last minute started. */
  private started: number[] = [];
  private downloadedBytes = 0;
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  /** Picture files being written, by file name. */
  private readonly writing = new Map<string, Promise<void>>();
  /** Settles once no pruning is under way. */
  private pruning: Promise<void> = Promise.resolve();

  constructor(options: PictureStoreOptions) {
    this.folder = options.folder;
    this.cache = options.cache;
    this.fetch = options.fetch;
    this.log = options.log ?? (() => {});
    this.now = options.now ?? (() => performance.now());
    this.sleep = options.sleep ?? defaultSleep;
    this.maxPerMinute = options.maxPerMinute ?? MAX_DOWNLOADS_PER_MINUTE;
    this.maxBytes = options.maxBytes ?? MAX_DOWNLOADED_BYTES;
  }

  /**
   * The SHA-256 of the picture at each of `urls`, in order: kept ones at once, the others
   * downloaded; false for one the host has no picture at; null for an address not on the image host or
   * one that failed (not remembered: asked again next time) or has not come within `withinMs`: a
   * download that has started goes on, and is kept for the next request; the others are given up,
   * so that they take none of its time.
   */
  async download(urls: readonly string[], withinMs?: number): Promise<PictureAnswer[]> {
    // Never while pictures are being pruned: one found kept could be deleted after.
    await this.pruning;
    const batch: Batch = { unreachable: false, isOver: false };
    const asked = urls.map((url) => this.picture(url, batch));
    const all = Promise.all(asked);
    if (withinMs === undefined || !(await isOpenAfter(all, withinMs, this.sleep))) return all;
    batch.isOver = true;
    return Promise.all(urls.map((url, i) => Promise.race([asked[i]!, this.remembered(url)])));
  }

  /**
   * The picture kept for `url`, however long ago it was downloaded; null when none is. Nothing
   * is downloaded, and the picture does not count as used.
   */
  async kept(url: string): Promise<KeptPicture | null> {
    await this.pruning;
    const entry = await this.cache.kept<Remembered>('picture', url);
    const value: unknown = entry?.value;
    if (typeof value !== 'object' || value === null) return null;
    const { sha256, type } = value as KeptPicture;
    // What the cache says makes a file path, so it is checked like anything read from disk.
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256) || !IMAGE_TYPES.has(type)) {
      return null;
    }
    const info = await stat(this.fileOf({ sha256, type })).catch(() => null);
    return info?.isFile() === true ? { sha256, type } : null;
  }

  /** As {@link PictureStore.kept}, with the file's bytes; null when they are not the ones named. */
  async keptBytes(url: string): Promise<(KeptPicture & { bytes: Uint8Array }) | null> {
    const picture = await this.kept(url);
    if (picture === null) return null;
    const bytes = await readFile(this.fileOf(picture)).catch(() => null);
    if (bytes === null || createHash('sha256').update(bytes).digest('hex') !== picture.sha256) {
      return null;
    }
    return { ...picture, bytes };
  }

  private fileOf(picture: KeptPicture): string {
    return path.join(this.folder, pictureFileName(picture));
  }

  /**
   * Deletes the pictures no play has asked for in {@link UNUSED_PICTURE_DAYS} days (each use
   * renews a picture's date), but those `inUse` names (the export jobs' pictures, by hash: a
   * queued or running job draws them later); downloads wait until it is done. Resolves to how
   * many were deleted.
   */
  prune(inUse: () => Promise<Iterable<string>>, now = Date.now()): Promise<number> {
    const done = this.pruning.then(() => this.removeUnused(inUse, now));
    this.pruning = done.then(
      () => {},
      () => {},
    );
    return done;
  }

  private removeUnused(inUse: () => Promise<Iterable<string>>, now: number): Promise<number> {
    return removeUnusedPictures(this.folder, inUse, now);
  }

  private picture(url: string, batch: Batch): Promise<PictureAnswer> {
    if (!isWebsitePictureUrl(url)) return Promise.resolve(null);
    const running = this.pending.get(url);
    if (running !== undefined) {
      running.askers.push(batch);
      return running.answer;
    }
    const askers = [batch];
    const answer = this.lookUp(url, batch, askers).finally(() => this.pending.delete(url));
    this.pending.set(url, { answer, askers });
    return answer;
  }

  /** What is known of `url`; null for an address to ask. */
  private async remembered(url: string): Promise<PictureAnswer> {
    const entry = await this.cache.get<Remembered>('picture', url).catch(() => null);
    if (entry === null) return null;
    if (entry.value === null) return false;
    // A picture whose file went (deleted by hand) is downloaded again.
    return (await this.has(entry.value)) ? entry.value.sha256 : null;
  }

  private async lookUp(
    url: string,
    batch: Batch,
    askers: readonly Batch[],
  ): Promise<PictureAnswer> {
    const remembered = await this.remembered(url);
    if (remembered !== null) return remembered;
    const isWanted = () => askers.some((asker) => !asker.isOver);
    return this.inTurn(async () => {
      if (batch.unreachable || !isWanted()) return null;
      if (!(await this.mayDownload()) || !isWanted()) return null;
      try {
        const picture = await this.fetchPicture(url);
        await this.cache.set('picture', url, picture).catch(() => {});
        return picture?.sha256 ?? false;
      } catch (error) {
        const code = error instanceof OrdError ? error.code : 'error';
        if (code === 'API_UNREACHABLE') batch.unreachable = true;
        this.log(`osu! API: a picture could not be downloaded (${code}).`);
        return null;
      }
    });
  }

  /**
   * Runs `work` once fewer than {@link CONCURRENT_DOWNLOADS} downloads are under way. A download
   * that ends hands its slot to the first one waiting, so that no newcomer can take it in
   * between (which would make one more than allowed).
   */
  private async inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= CONCURRENT_DOWNLOADS) {
      // Resolved with the slot of a download that ended: `active` already counts it.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next === undefined) this.active--;
      else next();
    }
  }

  /**
   * Waits until one more download may start without passing the per-minute limit, and counts it;
   * false when that would take longer than {@link MAX_DOWNLOAD_WAIT_MS} or the session's bytes
   * are used up. Starts are reserved in order, each at least a minute after the one `maxPerMinute`
   * places before it, so a request for more pictures than the limit is spread over the minutes,
   * not cut off.
   */
  private async mayDownload(): Promise<boolean> {
    if (this.downloadedBytes >= this.maxBytes) {
      this.log('osu! API: pictures are not downloaded any more in this session (size limit).');
      return false;
    }
    const now = this.now();
    this.started = this.started.filter((time) => time > now - 60_000);
    const earlier = this.started[this.started.length - this.maxPerMinute];
    const start = earlier === undefined ? now : Math.max(now, earlier + 60_000);
    if (start - now > MAX_DOWNLOAD_WAIT_MS) {
      this.log('osu! API: a picture was not downloaded (too many waiting for the limit).');
      return false;
    }
    this.started.push(start);
    if (start > now) await this.sleep(start - now);
    return true;
  }

  /** Whether `picture` is kept; when it is, it counts as used now (see `prune`). */
  private async has(picture: KeptPicture): Promise<boolean> {
    try {
      const now = new Date();
      await utimes(this.fileOf(picture), now, now);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Writes the file of `picture` unless a download of the same bytes is writing it already, and
   * resolves when that write has ended: pictures are named by their bytes, and several addresses
   * (a default avatar) can lead to the same ones. Each write waits for the one before it on
   * the same file, and on Windows a rename can wait for a program holding the file open.
   */
  private keep(picture: KeptPicture, bytes: Uint8Array): Promise<void> {
    const name = pictureFileName(picture);
    const running = this.writing.get(name);
    if (running !== undefined) return running;
    const write = (async () => {
      await mkdir(this.folder, { recursive: true });
      await writeFileAtomic(path.join(this.folder, name), bytes);
    })().finally(() => this.writing.delete(name));
    this.writing.set(name, write);
    return write;
  }

  /** Downloads, checks and keeps the picture at `url`; null when the host has none there. */
  private async fetchPicture(url: string): Promise<KeptPicture | null> {
    // One time limit for the picture, whatever redirects lead to it.
    const deadline = performance.now() + PICTURE_TIMEOUT_MS;
    let target = url;
    for (let hops = 0; ; hops++) {
      const timeoutMs = Math.max(0, deadline - performance.now());
      const response = await sendRequest(
        this.fetch,
        target,
        { method: 'GET', headers: { Accept: 'image/*' }, redirect: 'manual' },
        LABEL,
        this.log,
        pictureLimits(target, timeoutMs),
      );
      if (REDIRECT_STATUSES.has(response.status)) {
        const next = redirectTarget(response.headers.get('location'), target);
        if (next === null || hops === MAX_REDIRECTS) {
          this.log(`osu! API: a picture was redirected away (HTTP ${response.status}).`);
          throw httpError(response.status);
        }
        target = next;
        continue;
      }
      if (response.status === 404) return null;
      if (response.status < 200 || response.status >= 300) throw httpError(response.status);
      const bytes = response.body;
      this.downloadedBytes += bytes.length;
      const { type } = await checkImage(bytes);
      const picture = { sha256: createHash('sha256').update(bytes).digest('hex'), type };
      if (!(await this.has(picture))) await this.keep(picture, bytes);
      return picture;
    }
  }
}

/** Where a redirect from `from` leads, when that is one of the website's pictures too; null otherwise. */
function redirectTarget(location: string | null, from: string): string | null {
  if (location === null) return null;
  try {
    const next = new URL(location, from).href;
    return isWebsitePictureUrl(next) ? next : null;
  } catch {
    return null;
  }
}
