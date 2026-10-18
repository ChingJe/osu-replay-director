/**
 * Maps `ord://` URLs to files on disk.
 *
 * | URL                                     | Folder                                 |
 * | --------------------------------------- | -------------------------------------- |
 * | `ord://library/songs/<setId>/<path>`    | `<library>/songs/<setId>/<path>`       |
 * | `ord://library/skins/<skinId>/<path>`   | `<library>/skins/<skinId>/<path>`      |
 * | `ord://builtin-skin/<name>/<path>`      | `<builtinSkins>/<name>/<path>`         |
 * | `ord://app/<path>`                      | `<app>/<path>` (the built renderer)    |
 *
 * The URL is untrusted input. Every path segment is decoded and checked on its
 * own; segments that could change the meaning of the path (`.`, `..`,
 * separators, drive letters, control characters) are rejected rather than
 * normalised. Names are then looked up in the actual directory listings,
 * case-insensitively (skins and beatmap sets often reference `Hit300.PNG` as
 * `hit300.png`), so a file is only ever reached through names that really
 * exist. Finally the real path of the result (symbolic links resolved) must
 * still lie inside the real path of the area's root folder.
 */

import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export interface OrdRoots {
  /** The library folder; `songs/` and `skins/` live inside it. */
  library: string;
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
export function decodeSegments(pathname: string): string[] | OrdResolution {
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

/**
 * True when `segment` can only name a single entry inside a directory on every
 * platform: no traversal, no separators of any platform, no drive or stream
 * designators, no control characters.
 */
export function isSafeSegment(segment: string): boolean {
  if (segment === '' || segment === '.' || segment === '..') return false;
  // Separators (POSIX and Windows), drive letters and NTFS alternate data streams.
  if (/[/\\:]/.test(segment)) return false;
  // NUL and other control characters.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point.
  if (/[\u0000-\u001f\u007f]/.test(segment)) return false;
  // Windows ignores trailing dots and spaces, so `..` could be spelt `.. ` or `...`.
  if (/^[. ]+$/.test(segment)) return false;
  return true;
}

function foldName(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

/**
 * The entry of `dir` named `name`: an exact match when there is one, otherwise
 * the first (in sorted order) entry whose name matches case-insensitively.
 */
async function findEntry(dir: string, name: string): Promise<string | null> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  if (entries.includes(name)) return name;
  const folded = foldName(name);
  const matches = entries.filter((entry) => foldName(entry) === folded).sort();
  return matches[0] ?? null;
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Resolves `segments` below `root` through the real directory listings and
 * checks the result is a regular file whose real path stays inside `root`.
 */
export async function resolveBelow(
  root: string,
  segments: readonly string[],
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
    const entry = await findEntry(current, segment);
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

/** Maps an `ord://` URL to a file on disk; see the module comment for the layout and checks. */
export async function resolveOrdUrl(url: string, roots: OrdRoots): Promise<OrdResolution> {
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

  switch (parsed.hostname.toLowerCase()) {
    case 'library': {
      const [area, ...rest] = segments;
      if ((area !== 'songs' && area !== 'skins') || rest.length < 2)
        return fail(404, 'unknown library path');
      return resolveBelow(path.join(roots.library, area), rest);
    }
    case 'builtin-skin':
      if (segments.length < 2) return fail(404, 'unknown built-in skin path');
      return resolveBelow(roots.builtinSkins, segments);
    case 'app':
      if (roots.app === null) return fail(404, 'app files are not served');
      return resolveBelow(roots.app, segments.length === 0 ? ['index.html'] : segments);
    default:
      return fail(404, 'unknown host');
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
