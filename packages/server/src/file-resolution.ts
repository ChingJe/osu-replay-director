/**
 * Resolving untrusted relative paths to files below a root folder, as the
 * `ord://` protocol does: each name is looked up in the real directory
 * listing (case-insensitively), and the real path of the result (symbolic
 * links resolved) must still lie inside the real path of the root.
 */

import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DirectoryListings } from './directory-listings.ts';
import { isSafeSegment } from '@ord/core';

export type OrdResolution =
  | { ok: true; filePath: string }
  | {
      ok: false;
      /**
       * 400 malformed URL, 403 unsafe path, 404 not found, 409 a linked file that is not the one
       * that was linked, 422 a media file that cannot be indexed (the reason is a sentence for the user).
       */
      status: 400 | 403 | 404 | 409 | 422;
      /** Short explanation for logs; never contains absolute paths. */
      reason: string;
    };

export function fail(status: 400 | 403 | 404 | 409 | 422, reason: string): OrdResolution {
  return { ok: false, status, reason };
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Resolves `segments` below `root` through the real directory listings and
 * checks the result is a regular file whose real path stays inside `root`.
 */
export async function resolveBelow(
  root: string,
  segments: readonly string[],
  listings: DirectoryListings,
): Promise<OrdResolution> {
  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch {
    return fail(404, 'area folder does not exist');
  }

  let current = realRoot;
  for (const segment of segments) {
    if (!isSafeSegment(segment)) return fail(403, 'unsafe path segment');
    const entry = await listings.find(current, segment);
    if (entry === null) return fail(404, 'not found');
    current = path.join(current, entry);
  }

  let realFile: string;
  try {
    realFile = await realpath(current);
  } catch {
    return fail(404, 'not found');
  }
  if (!isInside(realRoot, realFile)) return fail(403, 'path escapes its folder');

  try {
    const info = await stat(realFile);
    if (!info.isFile()) return fail(404, 'not a file');
  } catch {
    return fail(404, 'not found');
  }
  return { ok: true, filePath: realFile };
}
