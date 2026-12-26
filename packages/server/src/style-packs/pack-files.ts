/**
 * The checks every reader of a style pack's files applies once the files are in memory, whether
 * they came out of a `.ordstyle` archive or lie in a folder: each picture must pass the check the
 * library's pictures pass (its structure and limits, no animation) and be of the kind its name
 * says, within the size a pack's picture may have; each font must start with the bytes of its
 * kind; `style.json` is checked as a whole by core's validator. Every problem is listed with where
 * it is (a JSON path in `style.json`, or the file's name). One function, so that installing a
 * file and checking a folder say the same things.
 */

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

/** One file of a pack, read whole. */
export interface PackFile {
  /** The name inside the pack (`style.json`, `images/frame.png`). */
  name: string;
  content: Buffer;
  /** Its first bytes (a font's kind is read from them). */
  head: Uint8Array;
}

/** What the checks gave. */
export type PackFilesChecked =
  | { ok: true; pack: ValidatedStylePack; fileNames: string[] }
  | { ok: false; errors: StylePackError[]; omitted: number };

/** The extension a picture of each kind has in a pack. */
const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

/**
 * The value of a pack's `style.json`, read as UTF-8 without a byte order mark. Throws a
 * `SyntaxError` for bytes that are not UTF-8 text or not JSON.
 */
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

/** What is wrong with a picture of the pack; null when it is sound. */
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
 * Checks the files of one pack. The names must already be ones a pack may have
 * (`styleEntryKind` is not null for each) and `style.json` among them. At most `maxErrors`
 * problems are listed, the others counted.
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
