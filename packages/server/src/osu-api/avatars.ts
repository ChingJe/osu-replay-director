/**
 * Players' profile pictures, downloaded from the osu! website's image host (`a.ppy.sh`) for
 * the leaderboard, the player info and the scenes (`osuApi.avatars`). Their addresses come with
 * the players in the API's answers (`OsuUserSummary.avatarUrl`), so a picture costs no API
 * request: the downloads send no token and do not count towards the API's limit, but are still
 * kept few at a time ({@link CONCURRENT_DOWNLOADS}) and never repeated while kept.
 *
 * An address is fetched only when it is on the image host (`isAvatarUrl`), and so is every
 * redirect followed (at most {@link MAX_REDIRECTS}), so that an answer cannot make the
 * application fetch other addresses. What comes back is never trusted: at most 2 MB, all of it
 * (redirects too) within the time of an API answer ({@link PICTURE_LIMITS}), so that a host that
 * stops answering part way holds no download for longer, and a picture by the library's own
 * checks (`checkImage`: its kind by its bytes, its structure, the size limits), whatever its
 * address or `Content-Type` say.
 *
 * A picture is kept in `folder` by the SHA-256 of its bytes (`<sha256>.<ext>`, served as
 * `ord://avatar/<sha256>`), which is what an export job refers to it by, so that a video drawn
 * later draws the very picture the preview showed. The address it came from is remembered in
 * the API cache (kind `avatar`), and so is an address the host does not have (404). Pictures
 * no play has asked for in two months are deleted when the application starts (`prune`), but
 * those an export job still draws.
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { assetEntryName, isAvatarUrl } from '@ord/core';
import type { ImageType } from '@ord/core';
import { checkImage } from '../assets/image-check.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import type { ApiCache } from './cache.ts';
import { OSU_SOURCE, REQUEST_TIMEOUT_MS, httpError } from './http.ts';
import { sendRequest } from '../net/http.ts';
import type { AnswerLimits, FetchLike } from '../net/http.ts';

/**
 * What one picture's request may cost: at most 2 MB (the website's are a few hundred kilobytes
 * at most), in the time of an API answer.
 */
const PICTURE_LIMITS: AnswerLimits = {
  maxBytes: 2 * 1024 * 1024,
  tooLarge: 'The profile picture is larger than 2 MB.',
  timeoutMs: REQUEST_TIMEOUT_MS,
  source: OSU_SOURCE,
};

/** Downloads under way at once, all requests together. */
const CONCURRENT_DOWNLOADS = 4;

/** How long a picture no play has asked for is kept. */
export const UNUSED_AVATAR_DAYS = 60;

/** A kept picture's file name: its SHA-256 and its kind's extension. */
const PICTURE_FILE = /^([0-9a-f]{64})\.[a-z0-9]+$/;

/** Redirects followed, each within the image host. */
const MAX_REDIRECTS = 2;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

const LABEL = 'GET profile picture';

/** A picture kept: its hash and kind (which name its file). */
interface KeptPicture {
  sha256: string;
  type: ImageType;
}

/** What the cache remembers of an address: its picture, or null when the host has none. */
type Remembered = KeptPicture | null;

/** The name of the file a picture is kept in, in the store's folder. */
function avatarFileName(picture: KeptPicture): string {
  return path.basename(assetEntryName(picture));
}

/** One request's downloads: those not started yet are given up once the host is unreachable. */
interface Batch {
  unreachable: boolean;
}

export interface AvatarStoreOptions {
  /** Where the pictures are kept; created when the first is. */
  folder: string;
  /** Where the addresses are remembered (the API cache, so that clearing it clears both). */
  cache: ApiCache;
  fetch: FetchLike;
  /** Logs problems (never a picture's bytes). */
  log?: (message: string) => void;
}

export class AvatarStore {
  private readonly folder: string;
  private readonly cache: ApiCache;
  private readonly fetch: FetchLike;
  private readonly log: (message: string) => void;
  /** Pictures being looked up or downloaded, by address: asked twice, fetched once. */
  private readonly pending = new Map<string, Promise<string | null>>();
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  /** Settles once no pruning is under way. */
  private pruning: Promise<void> = Promise.resolve();

  constructor(options: AvatarStoreOptions) {
    this.folder = options.folder;
    this.cache = options.cache;
    this.fetch = options.fetch;
    this.log = options.log ?? (() => {});
  }

  /**
   * The SHA-256 of the picture at each of `urls`, in order: kept ones at once, the others
   * downloaded; null for an address not on the image host, one the host has no picture at, or
   * one that failed (not remembered: asked again next time).
   */
  async download(urls: readonly string[]): Promise<(string | null)[]> {
    // Never while pictures are being pruned: one found kept could be deleted after.
    await this.pruning;
    const batch: Batch = { unreachable: false };
    return Promise.all(urls.map((url) => this.picture(url, batch)));
  }

  /**
   * Deletes the pictures no play has asked for in {@link UNUSED_AVATAR_DAYS} days (each use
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

  private async removeUnused(inUse: () => Promise<Iterable<string>>, now: number): Promise<number> {
    let names: string[];
    try {
      names = await readdir(this.folder);
    } catch {
      return 0;
    }
    const kept = new Set(await inUse());
    const before = now - UNUSED_AVATAR_DAYS * 24 * 3600_000;
    let removed = 0;
    for (const name of names) {
      const sha256 = PICTURE_FILE.exec(name)?.[1];
      if (sha256 === undefined || kept.has(sha256)) continue;
      const file = path.join(this.folder, name);
      const info = await stat(file).catch(() => null);
      if (info === null || !info.isFile() || info.mtimeMs >= before) continue;
      await rm(file, { force: true });
      removed++;
    }
    return removed;
  }

  private picture(url: string, batch: Batch): Promise<string | null> {
    if (!isAvatarUrl(url)) return Promise.resolve(null);
    const running = this.pending.get(url);
    if (running !== undefined) return running;
    const lookup = this.lookUp(url, batch).finally(() => this.pending.delete(url));
    this.pending.set(url, lookup);
    return lookup;
  }

  private async lookUp(url: string, batch: Batch): Promise<string | null> {
    const remembered = await this.cache.get<Remembered>('avatar', url).catch(() => null);
    if (remembered !== null) {
      if (remembered.value === null) return null;
      // A picture whose file went (deleted by hand) is downloaded again.
      if (await this.has(remembered.value)) return remembered.value.sha256;
    }
    return this.inTurn(async () => {
      if (batch.unreachable) return null;
      try {
        const picture = await this.fetchPicture(url);
        await this.cache.set('avatar', url, picture).catch(() => {});
        return picture?.sha256 ?? null;
      } catch (error) {
        const code = error instanceof OrdError ? error.code : 'error';
        if (code === 'API_UNREACHABLE') batch.unreachable = true;
        this.log(`osu! API: a profile picture could not be downloaded (${code}).`);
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

  /** Whether `picture` is kept; when it is, it counts as used now (see `prune`). */
  private async has(picture: KeptPicture): Promise<boolean> {
    try {
      const now = new Date();
      await utimes(path.join(this.folder, avatarFileName(picture)), now, now);
      return true;
    } catch {
      return false;
    }
  }

  /** Downloads, checks and keeps the picture at `url`; null when the host has none there. */
  private async fetchPicture(url: string): Promise<KeptPicture | null> {
    // One time limit for the picture, whatever redirects lead to it.
    const deadline = Date.now() + PICTURE_LIMITS.timeoutMs;
    let target = url;
    for (let hops = 0; ; hops++) {
      const timeoutMs = Math.max(0, deadline - Date.now());
      const response = await sendRequest(
        this.fetch,
        target,
        { method: 'GET', headers: { Accept: 'image/*' }, redirect: 'manual' },
        LABEL,
        this.log,
        { ...PICTURE_LIMITS, timeoutMs },
      );
      if (REDIRECT_STATUSES.has(response.status)) {
        const next = redirectTarget(response.headers.get('location'), target);
        if (next === null || hops === MAX_REDIRECTS) {
          this.log(`osu! API: a profile picture was redirected away (HTTP ${response.status}).`);
          throw httpError(response.status);
        }
        target = next;
        continue;
      }
      if (response.status === 404) return null;
      if (response.status < 200 || response.status >= 300) throw httpError(response.status);
      const bytes = response.body;
      const { type } = await checkImage(bytes);
      const picture = { sha256: createHash('sha256').update(bytes).digest('hex'), type };
      if (!(await this.has(picture))) {
        await mkdir(this.folder, { recursive: true });
        await writeFileAtomic(path.join(this.folder, avatarFileName(picture)), bytes);
      }
      return picture;
    }
  }
}

/** Where a redirect from `from` leads, when that is on the image host too; null otherwise. */
function redirectTarget(location: string | null, from: string): string | null {
  if (location === null) return null;
  try {
    const next = new URL(location, from).href;
    return isAvatarUrl(next) ? next : null;
  } catch {
    return null;
  }
}
