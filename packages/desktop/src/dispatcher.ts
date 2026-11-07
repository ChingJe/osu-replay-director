/**
 * Routes `window.ord.invoke` calls to their handlers. The renderer is not
 * trusted: the channel must be one of the contract's channels and the request
 * must have exactly the expected shape, otherwise the call fails with
 * `BAD_REQUEST` without reaching any handler.
 */
import {
  OPENABLE_FOLDERS,
  isIpcChannel,
  isLocalSource,
  isMd5Hex,
  isPlainObject,
  parseLibraryId,
} from '@ord/core';
import type { IpcChannel, IpcRequest, IpcResponse, IpcResult } from '@ord/core';
import { toIpcError } from '@ord/server';
import { EXPORT_VALIDATORS } from './validate-export.ts';
import { OSU_API_VALIDATORS } from './validate-osu-api.ts';
import { ASSET_VALIDATORS } from './validate-assets.ts';
import { LAYOUT_PRESET_VALIDATORS } from './validate-layout-presets.ts';
import { PROJECT_VALIDATORS } from './validate-projects.ts';
import { SETTINGS_VALIDATORS } from './validate-settings.ts';
import { THUMBNAIL_VALIDATORS } from './validate-thumbnail.ts';
import { isOfferToken } from './offered-paths.ts';
import {
  MAX_ID_LENGTH,
  MAX_PATH_LENGTH,
  hasExactKeys,
  isCount,
  isEmptyRequest,
  isLibraryId,
  isMod,
} from './request-shapes.ts';

export type IpcHandlers = {
  [C in IpcChannel]: (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
};

/** Most files accepted in one import or drop request. */
const MAX_IMPORT_PATHS = 1000;
/** Longest title accepted for a dialog. */
const MAX_TITLE_LENGTH = 200;
/** Most items accepted in one delete request. */
const MAX_DELETE_ITEMS = 1000;
/** Most mods accepted in a pp request; real plays have far fewer. */
const MAX_MODS = 32;
/** Most judgement snapshots accepted in one `pp.play` request. */
const MAX_SNAPSHOTS = 100_000;
/** The library kinds, as `LibraryKind` lists them. */
const LIBRARY_KINDS: readonly string[] = ['songs', 'skins', 'replays'];
/** The fields of `ScoreStatistics`. */
const STATISTICS_KEYS = [
  'great',
  'ok',
  'meh',
  'miss',
  'largeTickHit',
  'largeTickMiss',
  'smallTickHit',
  'smallTickMiss',
  'sliderTailHit',
] as const;

/** `{ id }` with a library id (`<source>:<id>`, a known source). */
function isIdRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['id']) &&
    typeof value.id === 'string' &&
    value.id.length <= MAX_ID_LENGTH &&
    parseLibraryId(value.id) !== null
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

const SNAPSHOT_KEYS = ['time', 'objects', 'maxCombo', 'statistics'];

/**
 * A `ScoreSnapshot` with non-negative integer counts and a finite time, and optionally a
 * non-negative integer `legacyTotalScore`.
 */
function isSnapshot(value: unknown): boolean {
  const withScore = isPlainObject(value) && Object.hasOwn(value, 'legacyTotalScore');
  if (withScore && !isCount(value.legacyTotalScore)) return false;
  return (
    hasExactKeys(value, withScore ? [...SNAPSHOT_KEYS, 'legacyTotalScore'] : SNAPSHOT_KEYS) &&
    typeof value.time === 'number' &&
    Number.isFinite(value.time) &&
    isCount(value.objects) &&
    isCount(value.maxCombo) &&
    hasExactKeys(value.statistics, STATISTICS_KEYS) &&
    STATISTICS_KEYS.every((key) => isCount((value.statistics as Record<string, unknown>)[key]))
  );
}

/** The fields of a `pp.difficulty` request: `beatmap` (set id and MD5) and `mods`. */
function hasBeatmapAndMods(value: Record<string, unknown>): boolean {
  const { beatmap, mods } = value;
  return (
    hasExactKeys(beatmap, ['setId', 'md5']) &&
    isLibraryId(beatmap.setId) &&
    isMd5Hex(beatmap.md5) &&
    Array.isArray(mods) &&
    mods.length <= MAX_MODS &&
    mods.every(isMod)
  );
}

function isDifficultyPerformanceRequest(value: unknown): boolean {
  return hasExactKeys(value, ['beatmap', 'mods']) && hasBeatmapAndMods(value);
}

/** As `pp.difficulty`, plus up to `MAX_SNAPSHOTS` snapshots in non-decreasing time order. */
function isPlayPerformanceRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['beatmap', 'mods', 'snapshots']) || !hasBeatmapAndMods(value)) {
    return false;
  }
  const { snapshots } = value;
  if (!Array.isArray(snapshots) || snapshots.length > MAX_SNAPSHOTS) return false;
  if (!snapshots.every(isSnapshot)) return false;
  return snapshots.every(
    (snapshot: { time: number }, index) =>
      index === 0 || snapshot.time >= snapshots[index - 1].time,
  );
}

/** `{ on }` with a boolean. */
function isFullScreenRequest(value: unknown): boolean {
  return hasExactKeys(value, ['on']) && typeof value.on === 'boolean';
}

/** `{ tokens }` with at most `MAX_IMPORT_PATHS` tokens. */
function isImportRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['tokens'])) return false;
  const { tokens } = value;
  return Array.isArray(tokens) && tokens.length <= MAX_IMPORT_PATHS && tokens.every(isOfferToken);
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

const VALIDATORS: { readonly [C in IpcChannel]: (request: unknown) => boolean } = {
  'app.info': isEmptyRequest,
  'library.listBeatmapSets': isEmptyRequest,
  'library.listSkins': isEmptyRequest,
  'library.beatmapSetManifest': isIdRequest,
  'library.skinManifest': isIdRequest,
  'library.listReplays': isListReplaysRequest,
  'library.import': isImportRequest,
  'library.dropFiles': isDropRequest,
  'dialog.openImportFiles': isEmptyRequest,
  'sources.status': isEmptyRequest,
  'sources.configure': isConfigureRequest,
  'sources.rescan': isRescanRequest,
  'sources.check': isEmptyRequest,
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
  'pp.difficulty': isDifficultyPerformanceRequest,
  'pp.play': isPlayPerformanceRequest,
  'window.isFullScreen': isEmptyRequest,
  'window.setFullScreen': isFullScreenRequest,
  'window.closeAnswer': (value) =>
    hasExactKeys(value, ['answer']) &&
    (value.answer === 'ready' ||
      value.answer === 'close' ||
      value.answer === 'asking' ||
      value.answer === 'stay'),
  ...EXPORT_VALIDATORS,
  ...OSU_API_VALIDATORS,
  ...LAYOUT_PRESET_VALIDATORS,
  ...PROJECT_VALIDATORS,
  ...ASSET_VALIDATORS,
  ...SETTINGS_VALIDATORS,
  ...THUMBNAIL_VALIDATORS,
};

/** True when `request` has the shape `channel` expects. */
export function isValidRequest(channel: IpcChannel, request: unknown): boolean {
  return VALIDATORS[channel](request);
}

export type Dispatch = (channel: unknown, request: unknown) => Promise<IpcResult<unknown>>;

/**
 * Creates the dispatcher. Handlers may throw; an `OrdError` becomes its
 * error code, anything else a generic `INTERNAL` error (and is passed to
 * `onUnexpectedError` for logging).
 */
export function createDispatcher(
  handlers: IpcHandlers,
  onUnexpectedError: (error: unknown) => void = () => {},
): Dispatch {
  return async (channel, request) => {
    if (!isIpcChannel(channel)) {
      return { ok: false, error: { code: 'BAD_REQUEST', message: 'Unknown channel.' } };
    }
    if (!isValidRequest(channel, request)) {
      return {
        ok: false,
        error: { code: 'BAD_REQUEST', message: `Invalid request for ${channel}.` },
      };
    }
    try {
      const handler = handlers[channel] as (request: unknown) => Promise<unknown>;
      return { ok: true, value: await handler(request) };
    } catch (error) {
      const ipcError = toIpcError(error);
      if (ipcError.code === 'INTERNAL') onUnexpectedError(error);
      return { ok: false, error: ipcError };
    }
  };
}
