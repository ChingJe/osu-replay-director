/**
 * Reading a JPEG file's structure (ITU-T T.81, Annex B): `SOI`, then marker segments; a frame
 * header (`SOFn`) gives the size; each scan (`SOS`) is followed by its entropy-coded data, which
 * runs to the next marker that is not a stuffed `FF 00` or a restart marker; the file ends with
 * `EOI`. A file without a frame header before its first scan, without a scan, or cut short before
 * `EOI` is refused.
 */

import { ByteReader, damaged } from './bytes.ts';
import type { ImageInfo } from './image-info.ts';

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const TEM = 0x01;

/** Frame headers: `C0`–`CF` but `C4` (DHT), `C8` (reserved) and `CC` (DAC). */
function isFrameHeader(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** Markers without a length: restarts, `SOI`, `EOI` and `TEM`. */
function standsAlone(marker: number): boolean {
  return (marker >= 0xd0 && marker <= 0xd7) || marker === SOI || marker === EOI || marker === TEM;
}

/** Reads a JPEG file's structure; throws an `ImageProblem` when it is not a sound one. */
export function readJpeg(bytes: Uint8Array): ImageInfo {
  const reader = new ByteReader(bytes);
  if (reader.u8(0) !== 0xff || reader.u8(1) !== SOI) throw damaged('no JPEG start marker');
  let at = 2;
  let size: { width: number; height: number } | null = null;
  let scans = 0;
  for (;;) {
    if (reader.u8(at) !== 0xff) throw damaged('a marker was expected');
    // Any number of fill bytes may come before a marker.
    while (reader.u8(at + 1) === 0xff) at++;
    const marker = reader.u8(at + 1);
    at += 2;
    if (marker === EOI) break;
    if (marker === 0x00 || marker === SOI) throw damaged('an unexpected marker');
    if (standsAlone(marker)) continue;
    const length = reader.u16be(at);
    if (length < 2) throw damaged('a segment of no length');
    reader.need(at, length);
    if (isFrameHeader(marker)) {
      if (size !== null) throw damaged('two frame headers');
      if (length < 8) throw damaged('a short frame header');
      size = { height: reader.u16be(at + 3), width: reader.u16be(at + 5) };
      if (size.height === 0) throw damaged('a frame whose height comes later');
    }
    at += length;
    if (marker !== SOS) continue;
    if (size === null) throw damaged('a scan before the frame header');
    scans++;
    // The scan's data: up to the next marker other than a stuffed zero or a restart.
    for (;;) {
      if (reader.u8(at) !== 0xff) {
        at++;
        continue;
      }
      const next = reader.u8(at + 1);
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7) || next === 0xff) {
        at += next === 0xff ? 1 : 2;
        continue;
      }
      break;
    }
  }
  if (size === null || scans === 0) throw damaged('it has no pixels');
  return { type: 'jpeg', ...size, frames: 1, durations: [], plays: 1 };
}
