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
const APP1 = 0xe1;
/** EXIF's Orientation tag (the Exif standard, 4.6.4 A): 5 to 8 turn the picture a quarter turn. */
const ORIENTATION = 0x0112;
const SHORT = 3;

/** Frame headers: `C0`–`CF` but `C4` (DHT), `C8` (reserved) and `CC` (DAC). */
function isFrameHeader(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** Markers without a length: restarts, `SOI`, `EOI` and `TEM`. */
function standsAlone(marker: number): boolean {
  return (marker >= 0xd0 && marker <= 0xd7) || marker === SOI || marker === EOI || marker === TEM;
}

/**
 * The Orientation that an `APP1` segment's data holds: null when it is not EXIF data, 1 (as
 * stored) when it has none or it cannot be read, which is how browsers show such a file. EXIF
 * data is `Exif` and two zeros, then a TIFF header and its first directory (the Exif standard, 4.5).
 */
function exifOrientation(data: Uint8Array): number | null {
  const head = [0x45, 0x78, 0x69, 0x66, 0, 0];
  if (data.length < head.length || head.some((byte, index) => data[index] !== byte)) return null;
  const tiff = head.length;
  const order = String.fromCharCode(data[tiff] ?? 0, data[tiff + 1] ?? 0);
  if (order !== 'II' && order !== 'MM') return 1;
  const little = order === 'II';
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const inside = (at: number, count: number): boolean => at >= 0 && at + count <= data.length;
  if (!inside(tiff, 8) || view.getUint16(tiff + 2, little) !== 42) return 1;
  const directory = tiff + view.getUint32(tiff + 4, little);
  if (!inside(directory, 2)) return 1;
  const entries = view.getUint16(directory, little);
  for (let index = 0; index < entries; index++) {
    const entry = directory + 2 + index * 12;
    if (!inside(entry, 12)) return 1;
    if (view.getUint16(entry, little) !== ORIENTATION) continue;
    if (view.getUint16(entry + 2, little) !== SHORT) return 1;
    const value = view.getUint16(entry + 8, little);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/**
 * Reads a JPEG file's structure; throws an `ImageProblem` when it is not a sound one. Its size is
 * as shown: a quarter turn when the first EXIF orientation before the scan is 5 to 8, as browsers
 * turn it by default (https://www.w3.org/TR/css-images-3/#the-image-orientation).
 */
export function readJpeg(bytes: Uint8Array): ImageInfo {
  const reader = new ByteReader(bytes);
  if (reader.u8(0) !== 0xff || reader.u8(1) !== SOI) throw damaged('no JPEG start marker');
  let at = 2;
  let size: { width: number; height: number } | null = null;
  let scans = 0;
  let orientation: number | null = null;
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
    if (marker === APP1 && scans === 0 && orientation === null) {
      orientation = exifOrientation(reader.slice(at + 2, length - 2));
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
  const turned = orientation !== null && orientation >= 5;
  const shown = turned ? { width: size.height, height: size.width } : size;
  return { type: 'jpeg', ...shown, frames: 1, durations: [], plays: 1 };
}
