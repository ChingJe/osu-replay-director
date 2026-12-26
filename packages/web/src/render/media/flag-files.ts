/**
 * The flags of countries, which the window's media keeps beside the library's pictures: each is
 * a vector file of the application (flag-icons), drawn into a picture when it is first used.
 */

import { flagRatio } from '@ord/core';
import square from '../../../../../node_modules/flag-icons/flags/1x1/ch.svg?url&no-inline';

const FILES = import.meta.glob<string>('../../../../../node_modules/flag-icons/flags/4x3/??.svg', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
});

/** The height a flag is drawn at, pixels: more than the largest a style shows it at in 4K. */
const HEIGHT = 480;

const FLAG_KEY = 'flag:';

/** The key the window's media keeps the flag of `code` under. */
export function flagKey(code: string): string {
  return `${FLAG_KEY}${code}`;
}

export function isFlagKey(key: string): boolean {
  return key.startsWith(FLAG_KEY);
}

/** The address of the file of the flag of `code`; null when the application has none. */
export function flagFile(code: string): string | null {
  if (code === 'CH') return square;
  const name = `/${code.toLowerCase()}.svg`;
  const path = Object.keys(FILES).find((each) => each.endsWith(name));
  return path === undefined ? null : FILES[path]!;
}

/** The text of a flag's file with the size it is drawn at, which the browser needs of a vector picture. */
export function sizedFlag(
  code: string,
  svg: string,
): { text: string; width: number; height: number } {
  const width = Math.round(HEIGHT * flagRatio(code));
  // Nepal's flag is not a rectangle: its file is cut to the outline, not padded to 4:3.
  const cut = code === 'NP' ? svg.replace('viewBox="0 0 640 480"', 'viewBox="0 0 393 480"') : svg;
  const text = cut.replace('<svg ', `<svg width="${width}" height="${HEIGHT}" `);
  return { text, width, height: HEIGHT };
}

/** The flag `key` names, as the bytes of a picture; null when the application has none. */
export async function flagPng(key: string): Promise<Uint8Array | null> {
  const code = key.slice(FLAG_KEY.length);
  const url = flagFile(code);
  if (url === null) return null;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for a flag`);
  const { text, width, height } = sizedFlag(code, await response.text());
  const address = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d')!.drawImage(image, 0, 0, width, height);
    const png = await canvas.convertToBlob({ type: 'image/png' });
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    URL.revokeObjectURL(address);
  }
}
