/**
 * The `.osr` replay format of osu! stable and osu!lazer.
 *
 * Field order and meaning follow osu!lazer's `LegacyScoreDecoder` and
 * `LegacyScoreEncoder` (MIT licence, Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>) and the osu! wiki's description of the format.
 */

import { OutputLimitError, decompress } from 'lzma1';
import { normalizeMods } from '../mods.ts';
import { decodeFrames } from './frames.ts';
import { LegacyMod, modsFromLegacyBits } from './legacy-mods.ts';
import { parseLazerScoreInfo } from './lazer-info.ts';
import { ByteReader, ReplayParseError, decodeUtf8 } from './reader.ts';
import type { LifeBarPoint, Replay, ReplayHeader } from './types.ts';

/** The first version number lazer writes; stable's are build dates below it. */
const FIRST_LAZER_VERSION = 30_000_000;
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

function tooLarge(what: string): ReplayParseError {
  return new ReplayParseError(
    'tooLarge',
    `The ${what} decompress to more than ${MAX_DECOMPRESSED_SIZE} bytes.`,
  );
}

/** The text of an LZMA-compressed field (LZMA-alone: properties, size, data). */
function decompressText(compressed: Uint8Array, what: string): string {
  let bytes: Uint8Array;
  try {
    // The decoder refuses a declared size over the limit before it allocates anything, and
    // stops at the limit for data of unknown size. An end marker before the declared size is
    // accepted as the end of the data, as some writers produce it. A declared size above the
    // limit is not rejected before decoding any more: the output bound is what keeps it safe.
    bytes = decompress(compressed, {
      maxOutputLength: MAX_DECOMPRESSED_SIZE,
      tolerateEarlyEndMarker: true,
    });
  } catch (error) {
    if (error instanceof OutputLimitError) throw tooLarge(what);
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

/** What the file holds before it is decompressed: every field, with the compressed blocks as bytes. */
interface OsrLayout {
  header: Omit<ReplayHeader, 'lazer'>;
  compressedFrames: Uint8Array | null;
  compressedScoreInfo: Uint8Array | null;
}

/** Reads every field of an `.osr` file, leaving its compressed blocks compressed. */
function readLayout(bytes: Uint8Array): OsrLayout {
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
  // The frames are the largest block; they are skipped by their length until a caller wants them.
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
  const mods =
    client === 'stable'
      ? normalizeMods([...modsFromLegacyBits(modsBits), { acronym: 'CL' }])
      : modsFromLegacyBits(modsBits);
  return {
    header: {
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
      onlineScoreId,
      targetPracticeAccuracy,
    },
    compressedFrames,
    compressedScoreInfo,
  };
}

/** The header with lazer's score information, which replaces the mods it lists. */
function withScoreInfo(layout: OsrLayout): ReplayHeader {
  const { compressedScoreInfo, header } = layout;
  const lazer =
    compressedScoreInfo && compressedScoreInfo.length > 0
      ? parseLazerScoreInfo(decompressText(compressedScoreInfo, 'score information'))
      : null;
  return { ...header, mods: lazer !== null ? lazer.mods : header.mods, lazer };
}

/**
 * Reads everything of an `.osr` file of osu!standard except its frames: the
 * header, the life bar, the ids after the frames and lazer's score
 * information. The compressed frames are skipped by their length and never
 * decompressed, so a file whose frames are damaged still reads. It throws a
 * `ReplayParseError` for a file that is not a replay of that mode, ends
 * early before the score information, or has damaged score information.
 *
 * The result has no frames, so it cannot be taken for a replay to play.
 */
export function readOsrHeader(bytes: Uint8Array): ReplayHeader {
  return withScoreInfo(readLayout(bytes));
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
  const layout = readLayout(bytes);
  const { compressedFrames } = layout;
  const { frames, rngSeed } =
    compressedFrames && compressedFrames.length > 0
      ? decodeFrames(decompressText(compressedFrames, 'frames'), {
          backInTime: layout.header.client === 'lazer' ? 'drop' : 'keep',
        })
      : { frames: [], rngSeed: null };
  return { ...withScoreInfo(layout), frames, rngSeed };
}
