/**
 * Request checks of the library, local installation, folder and file-dialog channels (the
 * `library.*`, `sources.*`, `shell.*` and import-related `dialog.*` channels of
 * `IpcContract`).
 */
import { OPENABLE_FOLDERS, isLocalSource, isMd5Hex, isPlainObject } from '@ord/core';
import type { IpcChannel } from '@ord/core';
import { isOfferToken } from './offered-paths.ts';
import {
  MAX_ID_LENGTH,
  MAX_PATH_LENGTH,
  MAX_TITLE_LENGTH,
  hasExactKeys,
  idRequest,
  isEmptyRequest,
  isLibraryId,
} from './request-shapes.ts';

/** Most files accepted in one import or drop request. */
const MAX_IMPORT_PATHS = 1000;
/** Most items accepted in one delete request. */
const MAX_DELETE_ITEMS = 1000;
/** Most skins asked about in one request. */
const MAX_PRESENCE_IDS = 1000;
/** The library kinds, as `LibraryKind` lists them. */
const LIBRARY_KINDS: readonly string[] = ['songs', 'skins', 'replays'];

/** `{ id }` with a library id (`<source>:<id>`, a known source). */
const isIdRequest = idRequest(isLibraryId);

/** `{ ids }` with any names of skins: a project may name one of a source this version lacks. */
function isSkinIdsRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['ids']) &&
    Array.isArray(value.ids) &&
    value.ids.length <= MAX_PRESENCE_IDS &&
    value.ids.every((id) => typeof id === 'string' && id.length <= MAX_ID_LENGTH)
  );
}

/** `{}` or `{ beatmapMd5 }` with an MD5 in lower-case hex. */
function isListReplaysRequest(value: unknown): boolean {
  if (hasExactKeys(value, [])) return true;
  return hasExactKeys(value, ['beatmapMd5']) && isMd5Hex(value.beatmapMd5);
}

/**
 * `{ source, mode, folder?, songsFolder? }`: only a manual mode takes folders (as tokens of
 * picked folders); only stable has a Songs folder.
 */
function isConfigureRequest(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const keys = Reflect.ownKeys(value);
  const allowed = ['source', 'mode', 'folder', 'songsFolder'];
  if (!keys.every((key) => typeof key === 'string' && allowed.includes(key))) return false;
  const { source, mode, songsFolder } = value;
  if (!isLocalSource(source)) return false;
  if (mode === 'auto' || mode === 'off') {
    return !Object.hasOwn(value, 'folder') && !Object.hasOwn(value, 'songsFolder');
  }
  if (mode !== 'manual') return false;
  if (Object.hasOwn(value, 'folder') && !isOfferToken(value.folder)) return false;
  if (!Object.hasOwn(value, 'songsFolder') || songsFolder === null) return true;
  return source === 'stable' && isOfferToken(songsFolder);
}

/** `{}` or `{ sources }` with distinct local sources. */
function isRescanRequest(value: unknown): boolean {
  if (hasExactKeys(value, [])) return true;
  if (!hasExactKeys(value, ['sources']) || !Array.isArray(value.sources)) return false;
  const { sources } = value;
  return sources.every(isLocalSource) && new Set(sources).size === sources.length;
}

/** `{ folder }`: one of the folders the main process opens by name. */
function isOpenFolderRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['folder']) &&
    (OPENABLE_FOLDERS as readonly unknown[]).includes(value.folder)
  );
}

function isTitleRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['title']) &&
    typeof value.title === 'string' &&
    value.title.length <= MAX_TITLE_LENGTH
  );
}

/** `{ kind, id }`: a library kind and a library id. */
function isItemKey(value: unknown): boolean {
  return (
    hasExactKeys(value, ['kind', 'id']) &&
    typeof value.kind === 'string' &&
    LIBRARY_KINDS.includes(value.kind) &&
    isLibraryId(value.id)
  );
}

/** `{ items }` with 1 to `MAX_DELETE_ITEMS` item keys. */
function isDeleteRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['items']) || !Array.isArray(value.items)) return false;
  const { items } = value;
  return items.length > 0 && items.length <= MAX_DELETE_ITEMS && items.every(isItemKey);
}

/** `{ <key> }` with a token. */
function isTokenRequest(key: string): (value: unknown) => boolean {
  return (value) => hasExactKeys(value, [key]) && isOfferToken(value[key]);
}

/** `{ tokens }` with at most `MAX_IMPORT_PATHS` tokens. */
function isTokensRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['tokens'])) return false;
  const { tokens } = value;
  return Array.isArray(tokens) && tokens.length <= MAX_IMPORT_PATHS && tokens.every(isOfferToken);
}

/** `{ tokens }` as for {@link isTokensRequest}, and `videos` (a boolean) when it has one. */
function isImportRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['tokens', 'videos'])) return isTokensRequest(value);
  const { videos, ...rest } = value;
  return typeof videos === 'boolean' && isTokensRequest(rest);
}

/**
 * `{ paths }` with 1 to `MAX_IMPORT_PATHS` strings of an accepted length; the handler refuses
 * each one that is not an absolute path on this computer on its own.
 */
function isDropRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['paths'])) return false;
  const { paths } = value;
  return (
    Array.isArray(paths) &&
    paths.length > 0 &&
    paths.length <= MAX_IMPORT_PATHS &&
    paths.every(
      (entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= MAX_PATH_LENGTH,
    )
  );
}

type LibraryChannel = Extract<
  IpcChannel,
  | `library.${string}`
  | `sources.${string}`
  | `shell.${string}`
  | 'dialog.openImportFiles'
  | 'dialog.pickFolder'
>;

export const LIBRARY_VALIDATORS: { readonly [C in LibraryChannel]: (request: unknown) => boolean } =
  {
    'library.listBeatmapSets': isEmptyRequest,
    'library.listSkins': isEmptyRequest,
    'library.skinPresence': isSkinIdsRequest,
    'library.unlistedSkins': isEmptyRequest,
    'library.beatmapSetManifest': isIdRequest,
    'library.skinManifest': isIdRequest,
    'library.listReplays': isListReplaysRequest,
    'library.import': isImportRequest,
    'library.listImportVideos': isTokensRequest,
    'library.dropFiles': isDropRequest,
    'dialog.openImportFiles': isEmptyRequest,
    'sources.status': isEmptyRequest,
    'sources.configure': isConfigureRequest,
    'sources.rescan': isRescanRequest,
    'sources.check': isEmptyRequest,
    'sources.findSkins': isSkinIdsRequest,
    'dialog.pickFolder': isTitleRequest,
    'library.delete': isDeleteRequest,
    'shell.showItem': isItemKey,
    'shell.openLibraryFolder': isEmptyRequest,
    'shell.openFolder': isOpenFolderRequest,
    'library.location': isEmptyRequest,
    'library.checkMove': isTokenRequest('folder'),
    'library.move': isTokenRequest('token'),
    'library.resetLocation': isEmptyRequest,
    'library.checkUse': isTokenRequest('folder'),
    'library.use': isTokenRequest('token'),
    'library.problem': (value) =>
      isEmptyRequest(value) || (hasExactKeys(value, ['again']) && typeof value.again === 'boolean'),
    'library.openChosen': isEmptyRequest,
    'library.leftBehind': (value) =>
      isEmptyRequest(value) || (hasExactKeys(value, ['told']) && typeof value.told === 'boolean'),
    'library.openLeft': isTokenRequest('token'),
  };
