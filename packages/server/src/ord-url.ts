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
 * | `ord://asset/<sha256>`                   | `<assets>/<sha256>.<ext>`             |
 * | `ord://asset/link-<hex>`                 | the file linked under that key (see below) |
 * | `ord://picture/<sha256>`                 | `<pictures>/<sha256>.<ext>` (the website's pictures), then `<websitePictures>` |
 * | `ord://style/<sha256>/images/<name>`     | `<styles>/<sha256>/images/<name>` (a style pack's picture) |
 * | `ord://style/<sha256>/fonts/<name>`      | `<styles>/<sha256>/fonts/<name>` (a style pack's font) |
 * | `ord://style/<sha256>/preview.png`       | `<styles>/<sha256>/preview.png`       |
 * | `ord://media-index/<key>`                | `<cache>/media-index/<key>.ordidx`    |
 * | `ord://media-peaks/<key>/<track>`        | `<cache>/media-peaks/<key>-<track>.peaks` |
 *
 * | `ord://stable/<kind>/<id>/<path>`        | a local osu! stable installation      |
 * | `ord://lazer/<kind>/<id>/<path>`         | a local osu!lazer installation        |
 *
 * The host is the item's library source (see `LibrarySource` in `@ord/core`).
 * The files of `stable` and `lazer` are found by the {@link LocalFileResolver}
 * after the URL passed the checks below.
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

import {
  ASSET_TYPES,
  IMAGE_TYPES,
  MEDIA_LIMITS,
  ASSET_KEY,
  SHA256_HEX,
  assetEntryName,
  isLinkKey,
  isLocalSource,
  isSafeSegment,
} from '@ord/core';
import type { AssetType, LibraryKind } from '@ord/core';
import { DirectoryListings } from './directory-listings.ts';
import { OrdError } from './errors.ts';
import { fail, resolveBelow } from './file-resolution.ts';
import type { OrdResolution } from './file-resolution.ts';

/**
 * Serves the files of the local osu! installations (`ord://stable/...`,
 * `ord://lazer/...`), which only the code that reads them knows how to find.
 */
export interface LocalFileResolver {
  /**
   * `segments` are the decoded, checked path segments after the kind: the
   * item's id, then the file's path (for replays, just `<id>.osr`).
   */
  resolve(
    source: 'stable' | 'lazer',
    kind: LibraryKind,
    segments: readonly string[],
  ): Promise<OrdResolution>;
}

export interface OrdRoots {
  /** Folder with one sub-folder per imported beatmap set (`DataPaths.songs`). */
  songs: string;
  /** Folder with one sub-folder per imported skin (`DataPaths.skins`). */
  skins: string;
  /** Folder holding the imported replays' `.osr` files (`DataPaths.replays`). */
  replays: string;
  /** Folder containing one sub-folder per built-in skin. */
  builtinSkins: string;
  /**
   * The library's asset folder: the files of the elements the user adds, each named by its
   * SHA-256 (`<sha256>.<ext>`), served by the hash alone under `ord://asset/`.
   */
  assets: string;
  /**
   * The pictures downloaded from the osu! website (`PictureStore`: profile pictures, covers,
   * badges), each named by its SHA-256, served by the hash alone under `ord://picture/`.
   */
  pictures: string;
  /**
   * The pictures projects keep, in the library (`WebsitePictures`), looked in for a hash the
   * cache has none of. Null when they are not served.
   */
  websitePictures?: string | null;
  /**
   * The installed style packs, one folder per pack named by the SHA-256 of its file; only its
   * `images/`, `fonts/` and `preview.png` are served. Null when they are not served.
   */
  styles?: string | null;
  /**
   * The drafts of folders of styles being edited, kept like the installed packs (one folder per
   * pack named by the SHA-256 of its file) and served the same way, under the same URLs: a hash
   * is looked up in `styles` first and then here. Null when they are not served.
   */
  styleDrafts?: string | null;
  /**
   * The media indexes (`ord://media-index/<sha256>`): the cache folder that holds them, and what
   * makes the index of a file of the asset folder that has none yet (it resolves when it is
   * there, and rejects when the library has no such file or it cannot be read). Null when they
   * are not served.
   */
  mediaIndex?: {
    folder: string;
    ensure(key: string): Promise<void>;
  } | null;
  /**
   * The files the library links to instead of holding: the file of a link key (`ord://asset/link-…`),
   * read only when it is the file that was linked (`ok`): a file that is not there answers 404, one
   * that is not the one linked 409. The page names the key and never a path. Null when links are not served.
   */
  links?: {
    resolve(
      key: string,
    ): Promise<{ ok: true; file: string } | { ok: false; state: 'offline' | 'changed' }>;
  } | null;
  /** The folder of the waveform peaks of media files (`ord://media-peaks/<sha256>/<track>`); null when they are not served. */
  mediaPeaks?: string | null;
  /** Built renderer files served under `ord://app/`; null when not served. */
  app: string | null;
  /** The local osu! installations; null when they are not served. */
  local: LocalFileResolver | null;
  /**
   * Whether the imported items and the asset folder are not served now (the library folder is
   * being moved); absent means they always are.
   */
  importedUnavailable?: () => boolean;
}

const SCHEME = 'ord:';

/** Upper bounds that keep a hostile URL from causing excessive work. */
const MAX_URL_LENGTH = 8192;
const MAX_SEGMENTS = 64;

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
  if ((host === 'imported' || host === 'asset') && roots.importedUnavailable?.()) {
    return fail(404, 'the library is being moved');
  }
  if (host === 'app') {
    if (roots.app === null) return fail(404, 'app files are not served');
    return resolveBelow(roots.app, segments.length === 0 ? ['index.html'] : segments, listings);
  }
  if (host === 'asset') {
    const [key] = segments;
    if (segments.length === 1 && key !== undefined && isLinkKey(key))
      return resolveLink(key, roots);
    return resolveByHash(segments, roots.assets, ASSET_TYPES);
  }
  if (host === 'media-index') return resolveMediaIndex(segments, roots);
  if (host === 'media-peaks') return resolveMediaPeaks(segments, roots);
  if (host === 'style') {
    return resolveStyleFile(segments, [roots.styles ?? null, roots.styleDrafts ?? null]);
  }
  if (host === 'picture') return resolvePicture(segments, roots);
  if (host === 'imported' && segments[0] === 'replays') {
    // A replay is a single file directly in its folder, never a folder.
    const name = segments[1];
    if (segments.length !== 2 || !name?.toLowerCase().endsWith('.osr')) {
      return fail(404, 'unknown replay path');
    }
    return resolveBelow(roots.replays, [name], listings);
  }
  if (isLocalSource(host)) {
    const kind = segments[0];
    if (roots.local === null) return fail(404, 'local installations are not served');
    if (kind !== 'songs' && kind !== 'skins' && kind !== 'replays') {
      return fail(404, 'unknown library path');
    }
    const rest = segments.slice(1);
    // A replay is one file named after its id; other items have an id and a path.
    if (kind === 'replays' ? rest.length !== 1 : rest.length < 2) {
      return fail(404, 'unknown library path');
    }
    return roots.local.resolve(host, kind, rest);
  }
  const root = libraryRoot(host, segments[0], roots);
  // The item id and at least one path segment must follow the kind.
  if (root === null || segments.length < 3) return fail(404, 'unknown library path');
  return resolveBelow(root, segments.slice(1), listings);
}

/** The website picture of the hash `segments` names: the cache's, or the one a project keeps. */
async function resolvePicture(
  segments: readonly string[],
  roots: OrdRoots,
): Promise<OrdResolution> {
  const cached = await resolveByHash(segments, roots.pictures, IMAGE_TYPES);
  const kept = roots.websitePictures ?? null;
  if (cached.ok || cached.status !== 404 || kept === null || roots.importedUnavailable?.()) {
    return cached;
  }
  return resolveByHash(segments, kept, IMAGE_TYPES);
}

/**
 * The file of `folder` (the asset folder, or a folder of website pictures) whose hash is the one segment
 * of `segments`, whatever its kind of `types` (only names the folder can have are looked up: the
 * hash and each kind's extension). Looked up afresh, not through the cached listings, since files
 * are added at any time.
 */
async function resolveByHash(
  segments: readonly string[],
  folder: string,
  types: readonly AssetType[],
): Promise<OrdResolution> {
  const [sha256] = segments;
  if (segments.length !== 1 || sha256 === undefined || !SHA256_HEX.test(sha256)) {
    return fail(404, 'unknown asset path');
  }
  const listings = new DirectoryListings();
  for (const type of types) {
    const name = assetEntryName({ sha256, type }).slice('assets/'.length);
    const resolution = await resolveBelow(folder, [name], listings);
    if (resolution.ok || resolution.status !== 404) return resolution;
  }
  return fail(404, 'not found');
}

/**
 * The picture or font of a style pack: `<sha256>/images|fonts/<name>`, or its preview. The
 * pack is looked for in each of `folders` in turn (the installed ones, then the drafts).
 */
async function resolveStyleFile(
  segments: readonly string[],
  folders: readonly (string | null)[],
): Promise<OrdResolution> {
  const [sha256, kind, name] = segments;
  const isPreview = segments.length === 2 && kind === 'preview.png';
  const isFile = segments.length === 3 && (kind === 'images' || kind === 'fonts');
  if (sha256 === undefined || !SHA256_HEX.test(sha256) || !(isPreview || isFile)) {
    return fail(404, 'unknown style path');
  }
  if (isFile && !/^[a-z0-9-]+\.[a-z0-9]+$/.test(name ?? '')) return fail(404, 'unknown style path');
  // Looked up afresh: packs are installed, and drafts made, at any time.
  let missing: OrdResolution = fail(404, 'unknown style path');
  for (const folder of folders) {
    if (folder === null) continue;
    const resolution = await resolveBelow(folder, segments, new DirectoryListings());
    if (resolution.ok || resolution.status !== 404) return resolution;
    missing = resolution;
  }
  return missing;
}

/** The file linked under `key`, when it is the file that was linked. */
async function resolveLink(key: string, roots: OrdRoots): Promise<OrdResolution> {
  if (roots.links === undefined || roots.links === null) return fail(404, 'links are not served');
  const found = await roots.links.resolve(key);
  if (found.ok) return { ok: true, filePath: found.file };
  return found.state === 'changed'
    ? fail(409, 'the linked file has changed')
    : fail(404, 'the linked file is not there');
}

/** The index of the file named by the one segment of `segments`, made when it is not there yet. */
async function resolveMediaIndex(
  segments: readonly string[],
  roots: OrdRoots,
): Promise<OrdResolution> {
  const [key] = segments;
  const { mediaIndex } = roots;
  if (segments.length !== 1 || key === undefined || !ASSET_KEY.test(key) || !mediaIndex) {
    return fail(404, 'unknown media index path');
  }
  try {
    await mediaIndex.ensure(key);
  } catch (error) {
    // A file the library has that cannot be indexed says why; any other failure is "not there".
    if (error instanceof OrdError && error.code === 'UNSUPPORTED_TYPE') {
      return fail(422, error.message);
    }
    return fail(404, 'no index for that file');
  }
  return resolveBelow(mediaIndex.folder, [`${key}.ordidx`], new DirectoryListings());
}

/** The kept peaks of track `segments[1]` of the file `segments[0]`. */
async function resolveMediaPeaks(
  segments: readonly string[],
  roots: OrdRoots,
): Promise<OrdResolution> {
  const [key, track] = segments;
  if (
    segments.length !== 2 ||
    key === undefined ||
    !ASSET_KEY.test(key) ||
    track === undefined ||
    !/^(?:0|[1-9][0-9]?)$/.test(track) ||
    Number(track) >= MEDIA_LIMITS.soundTracks ||
    !roots.mediaPeaks
  ) {
    return fail(404, 'unknown media peaks path');
  }
  return resolveBelow(roots.mediaPeaks, [`${key}-${track}.peaks`], new DirectoryListings());
}

/** The folder holding the items of `kind` from `source`; null when that combination is not served. */
function libraryRoot(source: string, kind: string | undefined, roots: OrdRoots): string | null {
  switch (source) {
    case 'imported':
      return kind === 'songs' ? roots.songs : kind === 'skins' ? roots.skins : null;
    case 'builtin':
      return kind === 'skins' ? roots.builtinSkins : null;
    default:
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
