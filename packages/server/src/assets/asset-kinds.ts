import { open } from 'node:fs/promises';
import path from 'node:path';
import {
  ASSET_TYPES,
  AUDIO_TYPES,
  SHA256_HEX,
  SOUND_TYPES,
  VIDEO_TYPES,
  assetEntryName,
  probeImage,
  stripControlCharacters,
} from '@ord/core';
import type { AssetType } from '@ord/core';
import { OrdError } from '../errors.ts';

export const isVideoType = (type: AssetType): boolean =>
  (VIDEO_TYPES as readonly string[]).includes(type);
export const isAudioType = (type: AssetType): boolean =>
  (AUDIO_TYPES as readonly string[]).includes(type);
/** The kinds of file read a part at a time by their tracks: movies and M4A sound. */
export const isMediaType = (type: AssetType): boolean => isVideoType(type) || type === 'm4a';

/**
 * The kinds of file the first bytes of a movie or sound file may stand for: an MP4, MOV or M4A
 * starts as an MP4 does, a WebM or Matroska file as a WebM does.
 */
export const FAMILY: Readonly<Partial<Record<AssetType, readonly AssetType[]>>> = {
  mp4: ['mp4', 'mov', 'm4a'],
  webm: ['webm', 'mkv'],
};

/** Longest name kept, characters. */
const MAX_NAME = 255;

const TYPE_OF_EXTENSION: ReadonlyMap<string, AssetType> = new Map(
  ASSET_TYPES.map((type) => [path.posix.extname(assetEntryName({ sha256: 'x', type })), type]),
);

/** The hash and kind of a file of the folder by its name; null for any other file. */
export function assetOfName(name: string): { sha256: string; type: AssetType } | null {
  const extension = path.extname(name);
  const sha256 = name.slice(0, -extension.length);
  const type = TYPE_OF_EXTENSION.get(extension);
  return type !== undefined && SHA256_HEX.test(sha256) ? { sha256, type } : null;
}

export function keptName(name: string): string {
  const plain = stripControlCharacters(path.basename(name.replaceAll('\\', '/')), {
    keepC1: true,
  });
  return [...plain].slice(0, MAX_NAME).join('') || 'file';
}

/** How long a picture's animation plays, ms; null for a still picture or an animation that never ends. */
export function animationLength(bytes: Uint8Array): number | null {
  const probe = probeImage(bytes);
  if (!probe.ok || probe.info.frames < 2 || probe.info.plays === 0) return null;
  const once = probe.info.durations.reduce((sum, duration) => sum + duration, 0);
  return once > 0 ? once * probe.info.plays : null;
}

/**
 * From the first bytes alone, so that a listing does not read stills whole: an animated PNG is
 * read as a still, and any GIF may animate (its frames must be counted).
 */
export async function mayAnimate(file: string, type: AssetType): Promise<boolean> {
  if (type === 'gif') return true;
  if (type !== 'webp') return false;
  const handle = await open(file, 'r');
  try {
    const head = new Uint8Array(32);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    // `RIFF`, size, `WEBP`, then `VP8X` whose flags byte has the animation bit (0x02).
    const text = new TextDecoder('latin1').decode(head.subarray(0, bytesRead));
    return text.slice(12, 16) === 'VP8X' && bytesRead > 20 && (head[20]! & 0x02) !== 0;
  } finally {
    await handle.close();
  }
}

export function notTakenMessage(types: readonly AssetType[]): string {
  const sound = 'an MP3, Ogg, WAV or FLAC sound file';
  if (types.every((type) => SOUND_TYPES.includes(type as never)))
    return `The file is not ${sound}.`;
  const media = 'a PNG, JPEG, WebP or GIF picture, nor an MP4, MOV, WebM or Matroska video';
  return `The file is not ${media}${types.some(isAudioType) ? `, nor ${sound}` : ''}.`;
}

/** UNSUPPORTED_TYPE unless `type` is one of `types`. */
export function refuseOther(type: AssetType, types: readonly AssetType[]): void {
  if (!types.includes(type)) {
    throw new OrdError('UNSUPPORTED_TYPE', `A ${type.toUpperCase()} file cannot be used here.`);
  }
}
