/**
 * Maps `ord://` URLs to files on disk.
 *
 * | URL                                      | Folder                                |
 * | ---------------------------------------- | ------------------------------------- |
 * | `ord://imported/songs/<setId>/<path>`    | `<songs>/<setId>/<path>`              |
 * | `ord://imported/skins/<skinId>/<path>`   | `<skins>/<skinId>/<path>`             |
 * | `ord://imported/replays/<id>.osr`        | `<replays>/<id>.osr`                  |
 * | `ord://builtin/skins/<name>/<path>`      | `<builtinSkins>/<name>/<path>`        |
 * | `ord://app/<path>`                       | `<app>/<path>` (the built renderer)   |
 *
 * The host is the item's library source (see `LibrarySource` in `@ord/core`);
 * `stable` and `lazer` are reserved for the local osu! installations and
 * answer 404 until they are served.
 *
 * The URL is untrusted input. Every path segment is decoded and checked on its
 * own; segments that are not a plain, portable entry name (see
 * `isSafeSegment`) are rejected rather than normalised. Names are then looked
 * up in the actual directory listings, case-insensitively (skins and beatmap
 * sets often reference `Hit300.PNG` as `hit300.png`), so a file is only ever
 * reached through names that really exist. Finally the real path of the
 * result (symbolic links resolved) must still lie inside the real path of
 * the area's root folder.
 */

import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { DirectoryListings } from './directory-listings.ts';
import { isSafeSegment } from './path-safety.ts';

export interface OrdRoots {
  /** Folder with one sub-folder per imported beatmap set (`DataPaths.songs`). */
  songs: string;
  /** Folder with one sub-folder per imported skin (`DataPaths.skins`). */
  skins: string;
  /** Folder holding the imported replays' `.osr` files (`DataPaths.replays`). */
  replays: string;
  /** Folder containing one sub-folder per built-in skin. */
  builtinSkins: string;
  /** Built renderer files served under `ord://app/`; null when not served. */
  app: string | null;
}

export type OrdResolution =
  | { ok: true; filePath: string }
  | {
      ok: false;
      /** 400 malformed URL, 403 unsafe path, 404 not found. */
      status: 400 | 403 | 404;
      /** Short explanation for logs; never contains absolute paths. */
      reason: string;
    };

const SCHEME = 'ord:';

/** Upper bounds that keep a hostile URL from causing excessive work. */
const MAX_URL_LENGTH = 8192;
const MAX_SEGMENTS = 64;

function fail(status: 400 | 403 | 404, reason: string): OrdResolution {
  return { ok: false, status, reason };
}

/**
 * Splits a URL path into decoded segments. Returns a failed resolution when
 * the path is malformed or contains a segment that is not a plain file name.
 */
function decodeSegments(pathname: string): string[] | OrdResolution {
  if (!pathname.startsWith('/')) return fail(400, 'path must be absolute within the URL');
  const raw = pathname.slice(1).split('/');
  if (raw.length > MAX_SEGMENTS) return fail(400, 'too many path segments');
  const segments: string[] = [];
  for (const part of raw) {
    if (part === '') return fail(400, 'empty path segment');
    let decoded: string;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return fail(400, 'invalid percent-encoding');
    }
    if (!isSafeSegment(decoded)) return fail(403, 'unsafe path segment');
    segments.push(decoded);
  }
  return segments;
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Resolves `segments` below `root` through the real directory listings and
 * checks the result is a regular file whose real path stays inside `root`.
 */
async function resolveBelow(
  root: string,
  segments: readonly string[],
  listings: DirectoryListings,
): Promise<OrdResolution> {
  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch {
    return fail(404, 'area folder does not exist');
  }

  let current = realRoot;
  for (const segment of segments) {
    if (!isSafeSegment(segment)) return fail(403, 'unsafe path segment');
    const entry = await listings.find(current, segment);
    if (entry === null) return fail(404, 'not found');
    current = path.join(current, entry);
  }

  let realFile: string;
  try {
    realFile = await realpath(current);
  } catch {
    return fail(404, 'not found');
  }
  if (!isInside(realRoot, realFile)) return fail(403, 'path escapes its folder');

  try {
    const info = await stat(realFile);
    if (!info.isFile()) return fail(404, 'not a file');
  } catch {
    return fail(404, 'not found');
  }
  return { ok: true, filePath: realFile };
}

/**
 * Maps an `ord://` URL to a file on disk; see the module comment for the
 * layout and checks. Pass a long-lived `listings` cache to avoid listing the
 * same directories on every request.
 */
export async function resolveOrdUrl(
  url: string,
  roots: OrdRoots,
  listings: DirectoryListings = new DirectoryListings(),
): Promise<OrdResolution> {
  if (url.length > MAX_URL_LENGTH) return fail(400, 'URL too long');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail(400, 'invalid URL');
  }
  if (parsed.protocol !== SCHEME) return fail(400, 'not an ord: URL');
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return fail(400, 'unexpected URL components');
  }

  // Work on the raw path rather than trusting earlier normalisation; Chromium
  // and Node do not agree on how custom schemes are normalised.
  const rawPath = rawPathname(url);
  if (rawPath === null) return fail(400, 'invalid URL');
  // An empty path (`ord://app/`) is allowed; it means the app's index page.
  const decoded = rawPath === '' || rawPath === '/' ? [] : decodeSegments(rawPath);
  if (!Array.isArray(decoded)) return decoded;
  const segments = decoded;

  const host = parsed.hostname.toLowerCase();
  if (host === 'app') {
    if (roots.app === null) return fail(404, 'app files are not served');
    return resolveBelow(roots.app, segments.length === 0 ? ['index.html'] : segments, listings);
  }
  if (host === 'imported' && segments[0] === 'replays') {
    // A replay is a single file directly in its folder, never a folder.
    const name = segments[1];
    if (segments.length !== 2 || !name?.toLowerCase().endsWith('.osr')) {
      return fail(404, 'unknown replay path');
    }
    return resolveBelow(roots.replays, [name], listings);
  }
  const root = libraryRoot(host, segments[0], roots);
  // The item id and at least one path segment must follow the kind.
  if (root === null || segments.length < 3) return fail(404, 'unknown library path');
  return resolveBelow(root, segments.slice(1), listings);
}

/** The folder holding the items of `kind` from `source`; null when that combination is not served. */
function libraryRoot(source: string, kind: string | undefined, roots: OrdRoots): string | null {
  switch (source) {
    case 'imported':
      return kind === 'songs' ? roots.songs : kind === 'skins' ? roots.skins : null;
    case 'builtin':
      return kind === 'skins' ? roots.builtinSkins : null;
    default:
      // `stable` and `lazer` are reserved; anything else is unknown.
      return null;
  }
}

/**
 * The path part of `url` exactly as written (still percent-encoded, dot
 * segments untouched), without query or fragment. Null when the URL has no
 * `scheme://host` prefix.
 */
function rawPathname(url: string): string | null {
  const match = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#\\]*/.exec(url);
  if (!match) return null;
  const rest = url.slice(match[0].length);
  const end = rest.search(/[?#]/);
  return end === -1 ? rest : rest.slice(0, end);
}
