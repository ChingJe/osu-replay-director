/**
 * Routes `window.ord.invoke` calls to their handlers. The renderer is not
 * trusted: the channel must be one of the contract's channels and the request
 * must have exactly the expected shape, otherwise the call fails with
 * `BAD_REQUEST` without reaching any handler.
 */
import path from 'node:path';
import { isIpcChannel, isLocalSource, isMd5Hex, isSettingValue, parseLibraryId } from '@ord/core';
import type { IpcChannel, IpcRequest, IpcResponse, IpcResult } from '@ord/core';
import { toIpcError } from '@ord/server';

export type IpcHandlers = {
  [C in IpcChannel]: (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
};

/** Longest id accepted in a request; real ids are far shorter. */
const MAX_ID_LENGTH = 512;
/** Most paths accepted in one import request. */
const MAX_IMPORT_PATHS = 1000;
/** Longest path accepted in a request. */
const MAX_PATH_LENGTH = 32_767;
/** Longest title accepted for a dialog. */
const MAX_TITLE_LENGTH = 200;
/** Most items accepted in one delete request. */
const MAX_DELETE_ITEMS = 1000;
/** Most mods accepted in a pp request, and settings per mod; real plays have far fewer. */
const MAX_MODS = 32;
const MAX_MOD_SETTINGS = 16;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A plain object whose own keys are exactly `keys`. */
function hasExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isEmptyRequest(value: unknown): boolean {
  return hasExactKeys(value, []);
}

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

function isPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_PATH_LENGTH &&
    !value.includes('\0')
  );
}

/**
 * `{ source, mode, path?, songsPath? }`: a manual mode needs an absolute
 * `path`; the others take no folders; only stable has a Songs folder.
 */
function isConfigureRequest(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const keys = Reflect.ownKeys(value);
  const allowed = ['source', 'mode', 'path', 'songsPath'];
  if (!keys.every((key) => typeof key === 'string' && allowed.includes(key))) return false;
  const { source, mode, songsPath } = value;
  if (!isLocalSource(source)) return false;
  if (mode === 'auto' || mode === 'off') {
    return !Object.hasOwn(value, 'path') && !Object.hasOwn(value, 'songsPath');
  }
  if (mode !== 'manual') return false;
  if (!isPath(value.path) || !path.isAbsolute(value.path)) return false;
  if (!Object.hasOwn(value, 'songsPath') || songsPath === null) return true;
  return source === 'stable' && isPath(songsPath) && path.isAbsolute(songsPath);
}

/** `{}` or `{ sources }` with distinct local sources. */
function isRescanRequest(value: unknown): boolean {
  if (hasExactKeys(value, [])) return true;
  if (!hasExactKeys(value, ['sources']) || !Array.isArray(value.sources)) return false;
  const { sources } = value;
  return sources.every(isLocalSource) && new Set(sources).size === sources.length;
}

function isTitleRequest(value: unknown): boolean {
  return (
    hasExactKeys(value, ['title']) &&
    typeof value.title === 'string' &&
    value.title.length <= MAX_TITLE_LENGTH
  );
}

/** A library id (`<source>:<id>`, a known source) of an accepted length. */
function isLibraryId(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= MAX_ID_LENGTH && parseLibraryId(value) !== null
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

/** `{ target }` with an absolute path. */
function isTargetRequest(value: unknown): boolean {
  return hasExactKeys(value, ['target']) && isPath(value.target) && path.isAbsolute(value.target);
}

/** An `AppliedMod`: an acronym of letters and digits, and optional settings of plain values. */
function isMod(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const keys = Reflect.ownKeys(value);
  if (!keys.every((key) => key === 'acronym' || key === 'settings')) return false;
  if (typeof value.acronym !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(value.acronym)) return false;
  if (!Object.hasOwn(value, 'settings')) return true;
  const { settings } = value;
  if (!isPlainObject(settings)) return false;
  const entries = Reflect.ownKeys(settings);
  return (
    entries.length <= MAX_MOD_SETTINGS &&
    entries.every((key) => typeof key === 'string' && isSettingValue(settings[key]))
  );
}

function isCount(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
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

function isPathsRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['paths'])) return false;
  const { paths } = value;
  return Array.isArray(paths) && paths.length <= MAX_IMPORT_PATHS && paths.every(isPath);
}

const VALIDATORS: { readonly [C in IpcChannel]: (request: unknown) => boolean } = {
  'app.info': isEmptyRequest,
  'library.listBeatmapSets': isEmptyRequest,
  'library.listSkins': isEmptyRequest,
  'library.beatmapSetManifest': isIdRequest,
  'library.skinManifest': isIdRequest,
  'library.listReplays': isListReplaysRequest,
  'library.import': isPathsRequest,
  'dialog.openImportFiles': isEmptyRequest,
  'sources.status': isEmptyRequest,
  'sources.configure': isConfigureRequest,
  'sources.rescan': isRescanRequest,
  'sources.check': isEmptyRequest,
  'dialog.pickFolder': isTitleRequest,
  'library.delete': isDeleteRequest,
  'shell.showItem': isItemKey,
  'shell.openLibraryFolder': isEmptyRequest,
  'library.location': isEmptyRequest,
  'library.checkMove': isTargetRequest,
  'library.move': isTargetRequest,
  'library.resetLocation': isEmptyRequest,
  'pp.difficulty': isDifficultyPerformanceRequest,
  'pp.play': isPlayPerformanceRequest,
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
