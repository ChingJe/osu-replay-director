/**
 * Reading the primitive types of osu!'s binary formats: little-endian
 * integers, ULEB128-prefixed strings, length-prefixed byte arrays and .NET
 * `DateTime` ticks. Follows osu!lazer's `SerializationReader` (MIT licence,
 * Copyright (c) ppy Pty Ltd <contact@ppy.sh>).
 */

/** Why a replay could not be read. */
export type ReplayParseErrorCode =
  /** The file ends before a field it must contain. */
  | 'truncated'
  /** A field holds a value the format does not allow. */
  | 'invalid'
  /** The game mode is not osu!standard. */
  | 'unsupportedMode'
  /** The compressed frames or score information cannot be decompressed. */
  | 'corruptCompressedData'
  /**
   * The compressed frames or score information would decompress to more
   * data, or the frames to more frames, than any real replay holds.
   */
  | 'tooLarge'
  /** A frame cannot be read. */
  | 'corruptFrames'
  /** Lazer's score information is not valid JSON. */
  | 'corruptScoreInfo';

export class ReplayParseError extends Error {
  readonly code: ReplayParseErrorCode;

  constructor(code: ReplayParseErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ReplayParseError';
    this.code = code;
  }
}

/** The first byte of a string that is present. */
const STRING_PRESENT = 0x0b;
/** The first byte of a null string. */
const STRING_NULL = 0x00;

/** .NET ticks (100 ns since 0001-01-01) at 1970-01-01 UTC. */
const UNIX_EPOCH_TICKS = 621_355_968_000_000_000n;
const TICKS_PER_MILLISECOND = 10_000n;

/** Milliseconds since 1970-01-01 UTC of a .NET tick count (rounded down). */
function ticksToUnixMilliseconds(ticks: bigint): number {
  const offset = ticks - UNIX_EPOCH_TICKS;
  const whole = offset / TICKS_PER_MILLISECOND;
  // BigInt division rounds towards zero; round down instead.
  return Number(offset < 0n && offset % TICKS_PER_MILLISECOND !== 0n ? whole - 1n : whole);
}

/**
 * `TextDecoder` exists wherever the core runs (browsers, Node, Electron), but
 * the core's type environment declares no platform globals, so it is typed
 * here by the one method used.
 */
const { TextDecoder: Utf8Decoder } = globalThis as unknown as {
  TextDecoder: new (label: 'utf-8') => { decode(bytes: Uint8Array): string };
};
const utf8 = new Utf8Decoder('utf-8');

/** The UTF-8 text of `bytes` (invalid sequences become U+FFFD). */
export function decodeUtf8(bytes: Uint8Array): string {
  return utf8.decode(bytes);
}

export class ByteReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private position = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  /** Bytes not read yet. */
  get remaining(): number {
    return this.bytes.length - this.position;
  }

  private take(length: number, what: string): number {
    if (length > this.remaining) {
      throw new ReplayParseError(
        'truncated',
        `The file ends in the middle of ${what} (offset ${this.position}).`,
      );
    }
    const start = this.position;
    this.position += length;
    return start;
  }

  byte(what: string): number {
    return this.view.getUint8(this.take(1, what));
  }

  uint16(what: string): number {
    return this.view.getUint16(this.take(2, what), true);
  }

  int32(what: string): number {
    return this.view.getInt32(this.take(4, what), true);
  }

  int64(what: string): bigint {
    return this.view.getBigInt64(this.take(8, what), true);
  }

  float64(what: string): number {
    return this.view.getFloat64(this.take(8, what), true);
  }

  bytesOf(length: number, what: string): Uint8Array {
    const start = this.take(length, what);
    return this.bytes.subarray(start, start + length);
  }

  /** A ULEB128 number: 7 bits per byte, low bits first. */
  private uleb128(what: string): number {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = this.byte(what);
      value += (byte & 0x7f) * scale;
      if ((byte & 0x80) === 0) return value;
      scale *= 128;
      if (scale > 2 ** 35) {
        throw new ReplayParseError('invalid', `The length of ${what} is too large.`);
      }
    }
  }

  /** A string: a null marker, or a present marker, a ULEB128 length and UTF-8 bytes. */
  string(what: string): string | null {
    const marker = this.byte(what);
    if (marker === STRING_NULL) return null;
    if (marker !== STRING_PRESENT) {
      throw new ReplayParseError(
        'invalid',
        `${what} does not start with a string marker (0x${marker.toString(16)}).`,
      );
    }
    const length = this.uleb128(what);
    return decodeUtf8(this.bytesOf(length, what));
  }

  /** A byte array: an int32 length (negative for null), then the bytes. */
  byteArray(what: string): Uint8Array | null {
    const length = this.int32(what);
    if (length < 0) return null;
    return this.bytesOf(length, what);
  }

  /** A `DateTime`: .NET ticks, as milliseconds since 1970-01-01 UTC. */
  dateTime(what: string): number {
    const ticks = this.int64(what);
    if (ticks < 0n) throw new ReplayParseError('invalid', `${what} is negative.`);
    return ticksToUnixMilliseconds(ticks);
  }
}
