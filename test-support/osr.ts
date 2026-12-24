/**
 * Synthetic `.osr` replay files for tests, made at test time. Nothing here
 * is a third-party asset.
 *
 * The layout follows osu!lazer's `LegacyScoreEncoder` (MIT licence,
 * Copyright (c) ppy Pty Ltd <contact@ppy.sh>): frame times are rounded to
 * integers and written as differences, a seed frame ends the frame list, and
 * versions from 30000001 on carry lazer's score information as compressed
 * JSON. The LZMA streams are compressed with the same library the parser
 * decompresses with.
 */

import { compress } from 'lzma1';
import type {
  LazerScoreInfo,
  LifeBarPoint,
  ReplayCounts,
  ReplayFrame,
} from '../packages/core/src/replay/types.ts';

/** A stable version (build date) for synthetic replays. */
export const STABLE_VERSION = 20_260_412;
/** A lazer version for synthetic replays. */
export const LAZER_VERSION = 30_000_016;

export interface OsrOptions {
  /** Default: 0 (osu!standard). */
  readonly mode?: number;
  /** Default: `STABLE_VERSION`. */
  readonly version?: number;
  /** Default: 32 zeros. */
  readonly beatmapMd5?: string | null;
  /** Default: `'player'`. */
  readonly playerName?: string | null;
  /** Default: null. */
  readonly replayMd5?: string | null;
  /** Default: all 0. */
  readonly counts?: Partial<ReplayCounts>;
  /** Default: 0. */
  readonly score?: number;
  /** Default: 0. */
  readonly maxCombo?: number;
  /** Default: false. */
  readonly perfect?: boolean;
  /** Stable's mod bits. Default: 0. */
  readonly modsBits?: number;
  /** Default: none (an empty string). */
  readonly lifeBar?: readonly LifeBarPoint[];
  /** Milliseconds since 1970-01-01 UTC, whole. Default: 2026-01-01. */
  readonly timestamp?: number;
  /** Default: none. */
  readonly frames?: readonly ReplayFrame[];
  /**
   * Writes stable's two frames at (256, -500) before `frames`: at time 0,
   * and at `skipTo` (default -1, no skip) relative to it.
   */
  readonly stableStartFrames?: boolean | { readonly skipTo: number };
  /** The seed of the seed frame; null leaves the frame out. Default: 0. */
  readonly rngSeed?: number | null;
  /**
   * The decompressed frame text, written instead of `frames`,
   * `stableStartFrames` and `rngSeed` (to test unusual files).
   */
  readonly frameText?: string;
  /** The bytes of the frames field, written as they are instead of any frames. */
  readonly rawFrames?: Uint8Array;
  /** Default: null (written as -1 when the version has the field). */
  readonly onlineScoreId?: number | null;
  /** Written when `modsBits` has Target Practice. Default: 0. */
  readonly targetPracticeAccuracy?: number;
  /**
   * Lazer's score information, written when the version has the field.
   * Default: none (an empty array).
   */
  readonly lazer?: LazerScoreInfo;
  /** The decompressed score information, written instead of `lazer`. */
  readonly lazerText?: string;
}

/** .NET ticks at 1970-01-01 UTC. */
const UNIX_EPOCH_TICKS = 621_355_968_000_000_000n;
export const DEFAULT_TIMESTAMP = Date.UTC(2026, 0, 1);

class ByteWriter {
  private readonly chunks: Uint8Array[] = [];

  private push(size: number, fill: (view: DataView) => void): void {
    const chunk = new Uint8Array(size);
    fill(new DataView(chunk.buffer));
    this.chunks.push(chunk);
  }

  byte(value: number): void {
    this.push(1, (view) => view.setUint8(0, value));
  }

  uint16(value: number): void {
    this.push(2, (view) => view.setUint16(0, value, true));
  }

  int32(value: number): void {
    this.push(4, (view) => view.setInt32(0, value, true));
  }

  int64(value: bigint): void {
    this.push(8, (view) => view.setBigInt64(0, value, true));
  }

  float64(value: number): void {
    this.push(8, (view) => view.setFloat64(0, value, true));
  }

  bytes(value: Uint8Array): void {
    this.chunks.push(value);
  }

  string(value: string | null): void {
    if (value === null) {
      this.byte(0x00);
      return;
    }
    const encoded = new TextEncoder().encode(value);
    this.byte(0x0b);
    let length = encoded.length;
    do {
      const low = length & 0x7f;
      length >>>= 7;
      this.byte(length > 0 ? low | 0x80 : low);
    } while (length > 0);
    this.bytes(encoded);
  }

  byteArray(value: Uint8Array): void {
    this.int32(value.length);
    this.bytes(value);
  }

  result(): Uint8Array {
    const total = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

/** A number as the clients write it: plain decimal, never an exponent. */
function formatNumber(value: number): string {
  const text = String(value);
  if (!/e/i.test(text)) return text;
  return value.toFixed(20).replace(/\.?0+$/, '');
}

function frameText(options: OsrOptions): string {
  if (options.frameText !== undefined) return options.frameText;
  const entries: string[] = [];
  let last = 0;
  const add = (time: number, x: number, y: number, buttons: number): void => {
    const rounded = Math.round(time);
    entries.push(`${rounded - last}|${formatNumber(x)}|${formatNumber(y)}|${buttons}`);
    last = rounded;
  };
  const start = options.stableStartFrames;
  if (start) {
    add(0, 256, -500, 0);
    add(typeof start === 'object' ? start.skipTo : -1, 256, -500, 0);
  }
  for (const frame of options.frames ?? []) add(frame.time, frame.x, frame.y, frame.buttons);
  const seed = options.rngSeed === undefined ? 0 : options.rngSeed;
  if (seed !== null) entries.push(`-12345|0|0|${seed}`);
  return entries.join(',');
}

function lazerJson(info: LazerScoreInfo): string {
  return JSON.stringify({
    online_id: info.onlineId ?? -1,
    mods: info.mods.map((mod) =>
      mod.settings ? { acronym: mod.acronym, settings: mod.settings } : { acronym: mod.acronym },
    ),
    statistics: info.statistics,
    maximum_statistics: info.maximumStatistics,
    client_version: info.clientVersion,
    ...(info.rank !== null ? { rank: info.rank } : {}),
    ...(info.userId !== null ? { user_id: info.userId } : {}),
    ...(info.totalScoreWithoutMods !== null
      ? { total_score_without_mods: info.totalScoreWithoutMods }
      : {}),
    pauses: info.pauses,
  });
}

function compressText(text: string): Uint8Array {
  return compress(new TextEncoder().encode(text));
}

/** An `.osr` file with the given contents. */
export function osrFile(options: OsrOptions = {}): Uint8Array {
  const version = options.version ?? STABLE_VERSION;
  const counts = options.counts ?? {};
  const modsBits = options.modsBits ?? 0;
  const out = new ByteWriter();
  out.byte(options.mode ?? 0);
  out.int32(version);
  out.string(options.beatmapMd5 === undefined ? '0'.repeat(32) : options.beatmapMd5);
  out.string(options.playerName === undefined ? 'player' : options.playerName);
  out.string(options.replayMd5 ?? null);
  for (const count of [
    counts.n300,
    counts.n100,
    counts.n50,
    counts.geki,
    counts.katu,
    counts.miss,
  ]) {
    out.uint16(count ?? 0);
  }
  out.int32(options.score ?? 0);
  out.uint16(options.maxCombo ?? 0);
  out.byte(options.perfect ? 1 : 0);
  out.int32(modsBits);
  out.string((options.lifeBar ?? []).map((point) => `${point.time}|${point.health}`).join(','));
  const timestamp = options.timestamp ?? DEFAULT_TIMESTAMP;
  out.int64(BigInt(timestamp) * 10_000n + UNIX_EPOCH_TICKS);
  out.byteArray(options.rawFrames ?? compressText(frameText(options)));
  const scoreId = options.onlineScoreId ?? -1;
  if (version >= 20_140_721) out.int64(BigInt(scoreId));
  else if (version >= 20_121_008) out.int32(scoreId);
  if (modsBits & (1 << 23)) out.float64(options.targetPracticeAccuracy ?? 0);
  if (version >= 30_000_001) {
    const text = options.lazerText ?? (options.lazer ? lazerJson(options.lazer) : null);
    if (text !== null) out.byteArray(compressText(text));
    else out.int32(0);
  }
  return out.result();
}
