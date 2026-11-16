/**
 * The `.osr` replay format of osu! stable and osu!lazer.
 *
 * Field order and meaning follow osu!lazer's `LegacyScoreDecoder` and
 * `LegacyScoreEncoder` (MIT licence, Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>) and the osu! wiki's description of the format.
 */

import { decompress } from 'lzma1';
import { normalizeMods } from '../mods.ts';
import { decodeFrames } from './frames.ts';
import { LegacyMod, modsFromLegacyBits } from './legacy-mods.ts';
import { parseLazerScoreInfo } from './lazer-info.ts';
import { ByteReader, ReplayParseError, decodeUtf8 } from './reader.ts';
import type { LifeBarPoint, Replay } from './types.ts';

/** The first version number lazer writes; stable's are build dates below it. */
export const FIRST_LAZER_VERSION = 30_000_000;
/** From this version on, lazer appends its score information. */
const FIRST_SCORE_INFO_VERSION = 30_000_001;
/** From this version on the online score id is 64 bits wide, before it 32. */
const FIRST_LONG_SCORE_ID_VERSION = 20_140_721;
/** Versions before this one have no online score id. */
const FIRST_SCORE_ID_VERSION = 20_121_008;

/** The only game mode the replays are read for (osu!standard). */
const MODE_OSU = 0;

/**
 * The most bytes a compressed field may decompress to. Real replays' frames
 * take well under 1 MiB (a long marathon map stays within a few); the limit
 * keeps a tiny file that claims or holds far more ("decompression bomb")
 * from taking seconds and gigabytes to read.
 */
export const MAX_DECOMPRESSED_SIZE = 32 * 1024 * 1024;

/** Bytes of an LZMA-alone header: properties (1), dictionary size (4), size (8). */
const LZMA_HEADER_SIZE = 13;
/** Where the header's uncompressed size (uint64, all bits set: unknown) starts. */
const LZMA_SIZE_OFFSET = 5;
/** Properties bytes are `(pb * 5 + lp) * 9 + lc` with pb, lp <= 4 and lc <= 8. */
const LZMA_MAX_PROPERTIES = (4 * 5 + 4) * 9 + 8;

function tooLarge(what: string): ReplayParseError {
  return new ReplayParseError(
    'tooLarge',
    `The ${what} decompress to more than ${MAX_DECOMPRESSED_SIZE} bytes.`,
  );
}

/**
 * The data with its header's uncompressed size checked against
 * `MAX_DECOMPRESSED_SIZE`, and whether that size was unknown. The decoder
 * stops at a declared size, so a declared size within the limit bounds the
 * output. A stream of unknown size (ended by an end marker) gets a copy whose
 * header declares one byte more than the limit: the decoder then stops there
 * at the latest, and an end marker before the declared size is accepted as
 * the end of the data.
 */
function withBoundedSize(data: Uint8Array, what: string): { data: Uint8Array; bounded: boolean } {
  // Data that is not LZMA at all is left for the decoder to reject as corrupt.
  if (data.length < LZMA_HEADER_SIZE || data[0]! > LZMA_MAX_PROPERTIES) {
    return { data, bounded: false };
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const low = view.getUint32(LZMA_SIZE_OFFSET, true);
  const high = view.getUint32(LZMA_SIZE_OFFSET + 4, true);
  if (low === 0xffff_ffff && high === 0xffff_ffff) {
    const copy = data.slice();
    const copyView = new DataView(copy.buffer);
    copyView.setUint32(LZMA_SIZE_OFFSET, MAX_DECOMPRESSED_SIZE + 1, true);
    copyView.setUint32(LZMA_SIZE_OFFSET + 4, 0, true);
    return { data: copy, bounded: true };
  }
  if (high !== 0 || low > MAX_DECOMPRESSED_SIZE) throw tooLarge(what);
  return { data, bounded: false };
}

/** The text of an LZMA-compressed field (LZMA-alone: properties, size, data). */
function decompressText(compressed: Uint8Array, what: string): string {
  const { data, bounded } = withBoundedSize(compressed, what);
  let bytes: Uint8Array;
  try {
    bytes = decompress(data);
  } catch (error) {
    // With the size bounded, a match that runs past it means more data than
    // the limit (the decoder reports it as exceeding the declared size).
    if (bounded && error instanceof Error && /declared size/.test(error.message)) {
      throw tooLarge(what);
    }
    throw new ReplayParseError('corruptCompressedData', `The ${what} cannot be decompressed.`, {
      cause: error,
    });
  }
  if (bytes.length > MAX_DECOMPRESSED_SIZE) throw tooLarge(what);
  return decodeUtf8(bytes);
}

/** The life bar graph: comma-separated `time|health` pairs; empty entries skipped. */
function parseLifeBar(text: string | null): LifeBarPoint[] {
  const points: LifeBarPoint[] = [];
  if (!text) return points;
  for (const entry of text.split(',')) {
    const [time, health] = entry.split('|');
    if (time === undefined || health === undefined) continue;
    const point = { time: Number(time), health: Number(health) };
    if (time.trim() !== '' && Number.isFinite(point.time) && Number.isFinite(point.health)) {
      points.push(point);
    }
  }
  return points;
}

/**
 * Reads an `.osr` file of osu!standard. Throws a `ReplayParseError` when the
 * file is not a replay of that mode, ends early, is corrupt or holds more
 * than any real replay (`MAX_DECOMPRESSED_SIZE`, `MAX_FRAMES`).
 *
 * The frames are decoded and corrected as the game does (see `decodeFrames`).
 * A stable replay's `mods` include `CL` (Classic) to say it was played by
 * stable's rules, as lazer marks them; a lazer replay's are those of its
 * score information.
 */
export function parseOsr(bytes: Uint8Array): Replay {
  const reader = new ByteReader(bytes);
  const mode = reader.byte('the game mode');
  if (mode !== MODE_OSU) {
    throw new ReplayParseError(
      'unsupportedMode',
      `Only osu!standard replays are supported (mode ${mode}).`,
    );
  }
  const version = reader.int32('the version');
  const beatmapMd5 = reader.string('the beatmap MD5');
  const playerName = reader.string('the player name');
  const replayMd5 = reader.string('the replay MD5');
  const counts = {
    n300: reader.uint16('the 300 count'),
    n100: reader.uint16('the 100 count'),
    n50: reader.uint16('the 50 count'),
    geki: reader.uint16('the geki count'),
    katu: reader.uint16('the katu count'),
    miss: reader.uint16('the miss count'),
  };
  const score = reader.int32('the score');
  const maxCombo = reader.uint16('the max combo');
  const perfect = reader.byte('the perfect flag') !== 0;
  const modsBits = reader.int32('the mods');
  const lifeBar = parseLifeBar(reader.string('the life bar graph'));
  const timestamp = reader.dateTime('the timestamp');
  const compressedFrames = reader.byteArray('the frames');

  let onlineScoreId: number | null = null;
  if (version >= FIRST_LONG_SCORE_ID_VERSION) {
    onlineScoreId = Number(reader.int64('the online score id'));
  } else if (version >= FIRST_SCORE_ID_VERSION) {
    onlineScoreId = reader.int32('the online score id');
  }
  if (onlineScoreId !== null && onlineScoreId <= 0) onlineScoreId = null;

  const targetPracticeAccuracy =
    modsBits & LegacyMod.TargetPractice ? reader.float64('the target practice accuracy') : null;
  const compressedScoreInfo =
    version >= FIRST_SCORE_INFO_VERSION ? reader.byteArray('the score information') : null;

  const client = version >= FIRST_LAZER_VERSION ? 'lazer' : 'stable';
  const { frames, rngSeed } =
    compressedFrames && compressedFrames.length > 0
      ? decodeFrames(decompressText(compressedFrames, 'frames'), {
          backInTime: client === 'lazer' ? 'drop' : 'keep',
        })
      : { frames: [], rngSeed: null };
  const lazer =
    compressedScoreInfo && compressedScoreInfo.length > 0
      ? parseLazerScoreInfo(decompressText(compressedScoreInfo, 'score information'))
      : null;

  const mods =
    lazer !== null
      ? lazer.mods
      : client === 'stable'
        ? normalizeMods([...modsFromLegacyBits(modsBits), { acronym: 'CL' }])
        : modsFromLegacyBits(modsBits);

  return {
    mode,
    version,
    client,
    beatmapMd5,
    playerName,
    replayMd5,
    counts,
    score,
    maxCombo,
    perfect,
    modsBits,
    mods,
    lifeBar,
    timestamp,
    frames,
    rngSeed,
    onlineScoreId,
    targetPracticeAccuracy,
    lazer,
  };
}
