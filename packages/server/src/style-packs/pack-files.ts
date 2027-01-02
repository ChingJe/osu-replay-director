// The checks of a style pack's files once they are in memory, from a `.ordstyle` or a folder, so
// that installing a file and checking a folder say the same things.

import {
  STYLE_PACK_JSON_NAME,
  STYLE_PACK_LIMITS,
  fontBytesMatch,
  styleEntryKind,
  validateStylePack,
} from '@ord/core';
import type { ImageInfo, StylePackError, ValidatedStylePack } from '@ord/core';
import { checkImage } from '../assets/image-check.ts';
import { OrdError } from '../errors.ts';
import { utf8Strict } from '../fs/zip.ts';

export interface PackFile {
  /** The name inside the pack (`style.json`, `images/frame.png`). */
  name: string;
  content: Buffer;
  head: Uint8Array;
}

export type PackFilesChecked =
  | { ok: true; pack: ValidatedStylePack; fileNames: string[] }
  | { ok: false; errors: StylePackError[]; omitted: number };

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

/** Throws a `SyntaxError` for bytes that are not UTF-8 text or not JSON. */
export function packJsonValue(content: Uint8Array): unknown {
  let text: string;
  try {
    text = utf8Strict.decode(content);
  } catch {
    throw new SyntaxError(`${STYLE_PACK_JSON_NAME} is not UTF-8 text`);
  }
  return JSON.parse(text);
}

function parseJson(content: Buffer, problems: StylePackError[]): unknown {
  try {
    return packJsonValue(content);
  } catch {
    problems.push({ path: STYLE_PACK_JSON_NAME, message: 'is not valid JSON text' });
    return undefined;
  }
}

/** Null when the picture is sound. */
async function imageProblem(
  content: Buffer,
  name: string,
  preview: boolean,
): Promise<string | null> {
  let info: ImageInfo;
  try {
    info = await checkImage(content);
  } catch (error) {
    if (error instanceof OrdError) return error.message;
    throw error;
  }
  const extension = name.slice(name.lastIndexOf('.') + 1);
  if (IMAGE_EXTENSIONS[info.type] !== extension) {
    return `is a ${info.type} picture, not a .${extension} file`;
  }
  if (info.frames !== 1) return 'is an animation; pictures of a style pack are still';
  const maxWidth = preview ? STYLE_PACK_LIMITS.previewWidth : STYLE_PACK_LIMITS.imageSide;
  const maxHeight = preview ? STYLE_PACK_LIMITS.previewHeight : STYLE_PACK_LIMITS.imageSide;
  if (info.width > maxWidth || info.height > maxHeight) {
    return `is ${info.width}×${info.height} pixels, larger than ${maxWidth}×${maxHeight}`;
  }
  return null;
}

/**
 * The names must already be ones a pack may have (`styleEntryKind` not null) and include
 * `style.json`. At most `maxErrors` problems are listed, the others counted.
 */
export async function checkPackFiles(
  files: readonly PackFile[],
  maxErrors: number,
): Promise<PackFilesChecked> {
  const problems: StylePackError[] = [];
  let json: unknown;
  for (const { name, content, head } of files) {
    const kind = styleEntryKind(name)!;
    if (kind === 'json') {
      json = parseJson(content, problems);
    } else if (kind === 'image' || kind === 'preview') {
      const message = await imageProblem(content, name, kind === 'preview');
      if (message !== null) problems.push({ path: name, message });
    } else if (kind === 'font') {
      const extension = name.slice(name.lastIndexOf('.') + 1);
      if (!fontBytesMatch(extension, head)) {
        problems.push({ path: name, message: `is not a ${extension} font file` });
      }
    }
  }
  const fileNames = files.map((file) => file.name);
  const result = json === undefined ? null : validateStylePack(json, fileNames, { maxErrors });
  if (result?.ok && problems.length === 0) {
    return { ok: true, pack: result.pack, fileNames };
  }
  const found = result === null || result.ok ? [] : result.errors;
  const all = [...found, ...problems];
  const errors = all.slice(0, maxErrors);
  const omitted = (result === null || result.ok ? 0 : result.omitted) + all.length - errors.length;
  return { ok: false, errors, omitted };
}
