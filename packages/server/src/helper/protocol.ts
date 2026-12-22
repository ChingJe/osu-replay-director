/**
 * The protocol between the application and its .NET helper (`helpers/ord-helper`), and the
 * format of the lazer index the helper writes. The helper implements the same names and shapes
 * (`Protocol/Messages.cs`, `Lazer/LazerIndexWriter.cs`).
 *
 * Transport: newline-delimited JSON over the helper's standard input and output, one message
 * per line (UTF-8), shaped like a subset of JSON-RPC 2.0 without the `jsonrpc` member. Requests
 * are handled one at a time in the order they arrive. Standard error carries diagnostics only.
 */

import type {
  AppliedMod,
  DifficultyPerformance,
  PlayPerformance,
  ScoreSnapshot,
  ScoreStatistics,
} from '@ord/core';
import { isRecord } from '../fs/json-guards.ts';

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
  /** A `.osu` file the request names cannot be parsed, or has no osu!standard hit objects. */
  | 'INVALID_BEATMAP'
  /** The computation of one item of a batch took longer than the helper allows one. */
  | 'TIME_LIMIT'
  /** There was not enough memory for one item of a batch, or for the others beside it. */
  | 'OUT_OF_MEMORY'
  | 'INTERNAL';

const HELPER_ERROR_CODES: ReadonlySet<string> = new Set<HelperErrorCode>([
  'BAD_REQUEST',
  'CANCELLED',
  'NOT_FOUND',
  'REALM_FORMAT_NEWER',
  'REALM_SCHEMA_UNSUPPORTED',
  'REALM_OPEN_FAILED',
  'INVALID_BEATMAP',
  'TIME_LIMIT',
  'OUT_OF_MEMORY',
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
  /**
   * Sets the only folder the helper may write in: every path it writes must lie inside it.
   * Paths it only reads (the `.osu` files of `pp.*`) may be anywhere.
   */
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
  /**
   * The versions of osu!'s packages the helper computes with. Star ratings and pp are cached
   * under `calculatorVersion`; a different one makes every cached value stale.
   */
  'pp.info': { params: Record<string, never>; result: { calculatorVersion: string } };
  /**
   * Star ratings of many difficulties, in one request: one result per item, in the same order.
   * A failing item does not fail the others. Reports progress (`phase: 'stars'`, units: items).
   */
  'pp.stars': {
    params: { beatmaps: PpBeatmap[] };
    result: {
      calculatorVersion: string;
      results: PpItemResult<{ starRating: number; maxCombo: number }>[];
    };
  };
  /**
   * pp of many finished plays, from their final judgement counts: one result per item, in the
   * same order. Reports progress (`phase: 'scores'`, units: items).
   */
  'pp.scores': {
    params: { scores: PpScore[] };
    result: {
      calculatorVersion: string;
      results: PpItemResult<{ starRating: number; pp: number }>[];
    };
  };
  /** The star rating, SS pp, strain graph and build-up of one difficulty under some mods. */
  'pp.difficulty': { params: PpBeatmap; result: DifficultyPerformance };
  /**
   * pp over time of one play given as snapshots (in time order, equal times allowed), against the
   * beatmap cut after each snapshot's `objects`; final, FC and SS pp as in `PlayPerformance`. Each
   * point's `fcPp` is the exception: it is projected against the whole beatmap.
   */
  'pp.play': { params: PpBeatmap & { snapshots: ScoreSnapshot[] }; result: PlayPerformance };
}

/**
 * A `.osu` file and the mods to compute it under. `path` is absolute; the helper only reads it
 * (it may lie in an osu! folder, outside the cache folder). `mods` are lazer's `APIMod`s as JSON
 * (`{ acronym, settings? }`, settings under lazer's names such as `speed_change`); a stable
 * replay's include `CL` (Classic).
 */
export interface PpBeatmap {
  path: string;
  mods: AppliedMod[];
}

/**
 * A finished play for `pp.scores`, as its replay file gives it: for a stable replay the header's
 * counts mapped as `ScoreStatistics` describes (tick and tail fields 0) and its total score as
 * `legacyTotalScore`; for a lazer replay the statistics stored in the file. The helper builds
 * osu!lazer's `ScoreInfo` from these (accuracy computed from the statistics, as lazer does).
 */
export interface PpScore extends PpBeatmap {
  statistics: ScoreStatistics;
  /**
   * A lazer replay's maximum statistics, when the file stores them. The accuracy is computed
   * against these, as osu!lazer and osu-tools do; otherwise against the beatmap's (a play whose
   * slider tails are not judged, such as one with ScoreV2, stores fewer than the beatmap gives).
   */
  maximumStatistics?: ScoreStatistics;
  maxCombo: number;
  /**
   * Stable's total score (ScoreV1) of a stable replay (mods with `CL`, without `SV2`): osu!lazer's
   * calculator estimates a legacy score's slider breaks from it. Absent otherwise.
   */
  legacyTotalScore?: number;
}

/** One item's outcome in a batch: its values, or why it failed (`NOT_FOUND`, `INVALID_BEATMAP`, `TIME_LIMIT`, `OUT_OF_MEMORY`, `INTERNAL`). */
export type PpItemResult<T> = ({ ok: true } & T) | { ok: false; error: HelperErrorBody };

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
  if (!isRecord(value)) return null;
  if ('id' in value) {
    if (!isRequestId(value.id)) return null;
    if ('result' in value) return { id: value.id, result: value.result };
    const error = value.error;
    if (!isRecord(error)) return null;
    if (typeof error.code !== 'string' || typeof error.message !== 'string') return null;
    // A code this version does not know (a newer helper) is treated as an internal error.
    const code = HELPER_ERROR_CODES.has(error.code) ? (error.code as HelperErrorCode) : 'INTERNAL';
    const body: HelperErrorBody = { code, message: error.message };
    if ('data' in error) body.data = error.data;
    return { id: value.id, error: body };
  }
  if (value.method !== 'progress' || !isRecord(value.params)) return null;
  const { requestId, done, total, phase } = value.params;
  if (!isRequestId(requestId) || typeof phase !== 'string') return null;
  if (typeof done !== 'number' || typeof total !== 'number') return null;
  return { method: 'progress', params: { requestId, done, total, phase } };
}

/** A beatmap of a lazer beatmap set in the index. */
export interface LazerBeatmap {
  /** `Beatmap.ID`, a lower-case GUID. */
  id: string;
  /** `Ruleset.ShortName`: 'osu', 'taiko', 'fruits', 'mania'; empty when unknown. */
  ruleset: string;
  difficultyName: string;
  md5: string;
  /** The `.osu` file's SHA-256; the file is the set's file with this hash. */
  sha256: string;
  /** The set's file whose hash is `sha256`, or null when there is none. */
  osuFile: string | null;
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  /** `Metadata.Author.Username`. */
  creator: string;
  audioFile: string;
  backgroundFile: string;
  /** -1 when not set. */
  previewTime: number;
  cs: number;
  ar: number;
  od: number;
  hp: number;
  lengthMs: number;
  bpm: number;
  objectCount: number;
  /** lazer's own star rating, -1 when not computed; for display only. */
  starRating: number;
  hidden: boolean;
}

/** A file of a set, skin or score: [name in the set, SHA-256 of the content]. */
export type LazerFile = [name: string, sha256: string];

/**
 * @internal The format's reference (the helper's tests and fakes write it); the application
 * reads the file field by field, as untrusted input (`installs/lazer/lazer-index.ts`).
 *
 * One line of the lazer index (`lazer-index.ndjson`): a header first, then the beatmap sets,
 * skins and scores in that order. Every entry is written, deleted and protected ones included.
 */
export type LazerIndexLine =
  | { type: 'header'; format: 1; helperVersion: string; schema: LazerSchemaSummary }
  | {
      type: 'set';
      /** `BeatmapSet.ID`, a lower-case GUID. */
      id: string;
      /** -1 when the set has none. */
      onlineId: number;
      /** Milliseconds since the Unix epoch. */
      dateAdded: number;
      deletePending: boolean;
      protected: boolean;
      files: LazerFile[];
      beatmaps: LazerBeatmap[];
    }
  | {
      type: 'skin';
      id: string;
      name: string;
      creator: string;
      protected: boolean;
      instantiation: string;
      deletePending: boolean;
      files: LazerFile[];
    }
  | {
      type: 'score';
      id: string;
      /** The MD5 of the linked beatmap (`Score.BeatmapInfo.MD5Hash`); null without a link. */
      beatmapMd5: string | null;
      /** `Score.BeatmapHash`: the SHA-256 of the `.osu` file when the score was set. */
      beatmapHash: string | null;
      ruleset: string;
      isLegacy: boolean;
      deletePending: boolean;
      /** Milliseconds since the Unix epoch. */
      date: number;
      /** Usually one `.osr` file. */
      files: LazerFile[];
    };
