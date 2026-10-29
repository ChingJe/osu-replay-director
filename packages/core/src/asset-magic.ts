/**
 * What kind of file a picture or video is by its first bytes (its "magic bytes"), whatever its
 * name says: a file packed or added as one kind must start as that kind does.
 *
 * - PNG: the 8-byte PNG signature.
 * - JPEG: `FF D8 FF`.
 * - WebP: a RIFF container (`RIFF`, 4 bytes of size) of form `WEBP`.
 * - GIF: `GIF87a` or `GIF89a`.
 * - MP4: an ISO base media file whose first box is `ftyp` (bytes 4–7).
 * - WebM: an EBML header (`1A 45 DF A3`).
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

/** The kind of file `bytes` (its start: 12 bytes tell every kind) is; null for none. */
export function assetTypeOfBytes(bytes: Uint8Array): AssetType | null {
  if (startsWith(bytes, PNG)) return 'png';
  if (startsWith(bytes, JPEG)) return 'jpeg';
  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return 'webp';
  if (startsWith(bytes, GIF87) || startsWith(bytes, GIF89)) return 'gif';
  if (startsWith(bytes, FTYP, 4)) return 'mp4';
  if (startsWith(bytes, EBML)) return 'webm';
  return null;
}
