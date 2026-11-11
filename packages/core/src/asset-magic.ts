/**
 * What kind of file a picture, video or sound is by its first bytes (its "magic bytes"), whatever its
 * name says: a file packed or added as one kind must start as that kind does.
 *
 * - PNG: the 8-byte PNG signature.
 * - JPEG: `FF D8 FF`.
 * - WebP: a RIFF container (`RIFF`, 4 bytes of size) of form `WEBP`.
 * - GIF: `GIF87a` or `GIF89a`.
 * - MP4: an ISO base media file whose first box is `ftyp` (bytes 4–7). The same bytes start a
 *   QuickTime MOV and an M4A: which of the three it is, is told by the file's tracks and brand
 *   (`inspectMedia`).
 * - WebM: an EBML header (`1A 45 DF A3`); a Matroska file starts the same way.
 * - MP3: an ID3v2 tag (`ID3`), or a frame header of layer III (`FF Ex`/`FF Fx` with the layer and
 *   version bits of MPEG audio layer III).
 * - Ogg: `OggS`.
 * - WAV: a RIFF container of form `WAVE`.
 * - FLAC: `fLaC`.
 */

import type { AssetType } from './asset-refs.ts';

function startsWith(bytes: Uint8Array, prefix: readonly number[], at = 0): boolean {
  if (bytes.length < at + prefix.length) return false;
  return prefix.every((byte, index) => bytes[at + index] === byte);
}

const ascii = (text: string): number[] => [...text].map((character) => character.charCodeAt(0));

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const RIFF = ascii('RIFF');
const WEBP = ascii('WEBP');
const GIF87 = ascii('GIF87a');
const GIF89 = ascii('GIF89a');
const FTYP = ascii('ftyp');
const EBML = [0x1a, 0x45, 0xdf, 0xa3];
const ID3 = ascii('ID3');
const OGG = ascii('OggS');
const WAVE = ascii('WAVE');
const FLAC = ascii('fLaC');

/** `FF` then 11 bits of sync, a version other than the reserved one and layer III. */
function isMp3Frame(bytes: Uint8Array): boolean {
  if (bytes.length < 2 || bytes[0] !== 0xff) return false;
  const second = bytes[1]!;
  return (second & 0xe0) === 0xe0 && ((second >> 3) & 3) !== 1 && ((second >> 1) & 3) === 1;
}

/** The kind of file `bytes` (its start: 12 bytes tell every kind) is; null for none. */
export function assetTypeOfBytes(bytes: Uint8Array): AssetType | null {
  if (startsWith(bytes, PNG)) return 'png';
  if (startsWith(bytes, JPEG)) return 'jpeg';
  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return 'webp';
  if (startsWith(bytes, GIF87) || startsWith(bytes, GIF89)) return 'gif';
  if (startsWith(bytes, FTYP, 4)) return 'mp4';
  if (startsWith(bytes, EBML)) return 'webm';
  if (startsWith(bytes, ID3) || isMp3Frame(bytes)) return 'mp3';
  if (startsWith(bytes, OGG)) return 'ogg';
  if (startsWith(bytes, RIFF) && startsWith(bytes, WAVE, 8)) return 'wav';
  if (startsWith(bytes, FLAC)) return 'flac';
  return null;
}
