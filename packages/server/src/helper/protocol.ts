/**
 * The protocol between the application and its .NET helper (`helpers/ord-helper`). The helper
 * implements the same names and shapes (`Protocol/Messages.cs`).
 *
 * Transport: newline-delimited JSON over the helper's standard input and output, one message
 * per line (UTF-8), shaped like a subset of JSON-RPC 2.0 without the `jsonrpc` member. Requests
 * are handled one at a time in the order they arrive. Standard error carries diagnostics only.
 */

/** Raised whenever the shape of an existing method changes; new methods may be added freely. */
export const HELPER_PROTOCOL_VERSION = 1;

export type HelperErrorCode =
  /** An unknown method, or parameters of the wrong shape. */
  | 'BAD_REQUEST'
  | 'CANCELLED'
  /** A file the request names does not exist. */
  | 'NOT_FOUND'
  /** The database was written by a newer Realm than the helper's. */
  | 'REALM_FORMAT_NEWER'
  /** A class or property the index needs is missing or has another type; `data: { missing: string[] }`. */
  | 'REALM_SCHEMA_UNSUPPORTED'
  /** Any other failure to open or read the database (for example an inconsistent copy). */
  | 'REALM_OPEN_FAILED'
  | 'INTERNAL';

const HELPER_ERROR_CODES: ReadonlySet<string> = new Set<HelperErrorCode>([
  'BAD_REQUEST',
  'CANCELLED',
  'NOT_FOUND',
  'REALM_FORMAT_NEWER',
  'REALM_SCHEMA_UNSUPPORTED',
  'REALM_OPEN_FAILED',
  'INTERNAL',
]);

export interface LazerSchemaSummary {
  /** Each class's persisted name → its property names, sorted; for diagnostics and cache checks. */
  classes: Record<string, string[]>;
  /** Properties of the classes the index reads that it does not use (`Class.Property`). */
  unknownProperties: string[];
}

export interface LazerIndexCounts {
  beatmapSets: number;
  beatmaps: number;
  skins: number;
  scores: number;
  /** File usages written, over all sets, skins and scores. */
  files: number;
}

export interface HelperMethods {
  'helper.hello': {
    params: { protocol: number };
    result: {
      protocol: number;
      helperVersion: string;
      realmVersion: string;
      runtime: string;
      methods: string[];
    };
  };
  /** Sets the only folder the helper may write in; every later path must lie inside it. */
  'helper.configure': { params: { cacheDir: string }; result: Record<string, never> };
  /**
   * Reads a copy of lazer's database and writes its index (`LazerIndexLine`s) to `outPath`.
   * Both paths must be absolute and inside the configured cache folder (else BAD_REQUEST).
   */
  'lazer.readIndex': {
    params: { realmPath: string; outPath: string };
    result: {
      counts: LazerIndexCounts;
      schema: LazerSchemaSummary;
      /** The copy was in an older file format and Realm upgraded it before reading. */
      upgradedFormat: boolean;
      elapsedMs: number;
    };
  };
  'helper.shutdown': { params: Record<string, never>; result: Record<string, never> };
}

export type HelperMethod = keyof HelperMethods;

/** application → helper */
export interface HelperRequest<M extends HelperMethod = HelperMethod> {
  id: number;
  method: M;
  params: HelperMethods[M]['params'];
}

/**
 * application → helper, without an id: cancels the request `id` whether it runs or waits. The
 * helper then answers that request with CANCELLED (unless it already finished).
 */
export interface HelperCancelNotification {
  method: '$/cancel';
  params: { id: number };
}

export interface HelperErrorBody {
  code: HelperErrorCode;
  message: string;
  data?: unknown;
}

/** helper → application */
export type HelperResponse =
  { id: number; result: unknown } | { id: number; error: HelperErrorBody };

export interface HelperProgressParams {
  requestId: number;
  done: number;
  total: number;
  phase: string;
}

/** helper → application, without an id; sent only while a request is handled. */
export interface HelperNotification {
  method: 'progress';
  params: HelperProgressParams;
}

export type HelperMessage = HelperResponse | HelperNotification;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRequestId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Parses one line the helper wrote. Returns null when it is not a well-formed response or
 * progress notification; results are not checked here (each method's caller knows its shape).
 */
export function parseHelperMessage(line: string): HelperMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  if ('id' in value) {
    if (!isRequestId(value.id)) return null;
    if ('result' in value) return { id: value.id, result: value.result };
    const error = value.error;
    if (!isObject(error)) return null;
    if (typeof error.code !== 'string' || typeof error.message !== 'string') return null;
    // A code this version does not know (a newer helper) is treated as an internal error.
    const code = HELPER_ERROR_CODES.has(error.code) ? (error.code as HelperErrorCode) : 'INTERNAL';
    const body: HelperErrorBody = { code, message: error.message };
    if ('data' in error) body.data = error.data;
    return { id: value.id, error: body };
  }
  if (value.method !== 'progress' || !isObject(value.params)) return null;
  const { requestId, done, total, phase } = value.params;
  if (!isRequestId(requestId) || typeof phase !== 'string') return null;
  if (typeof done !== 'number' || typeof total !== 'number') return null;
  return { method: 'progress', params: { requestId, done, total, phase } };
}
