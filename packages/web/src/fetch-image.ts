/** Fetching a skin's or a beatmap's picture, refusing one too large to decode safely. */

import { IMAGE_LIMITS, imageSizeProblem } from '@ord/core';
import { fetchOk } from './fetch.ts';

/**
 * Fetches the picture at `url` and returns it as a blob, rejecting when it cannot be fetched or
 * is beyond the limits of pictures (see `imageSizeProblem`). A picture inside an imported skin or
 * beatmap is somebody else's file, and decoding one of enormous size would exhaust the page's
 * memory, so every way of showing such a picture decodes only what this has passed.
 */
export async function fetchCheckedImage(
  url: string,
  signal?: AbortSignal,
  side: number = IMAGE_LIMITS.side,
): Promise<Blob> {
  const response = signal === undefined ? await fetchOk(url) : await fetchOk(url, signal);
  const blob = await response.blob();
  const problem = imageSizeProblem(new Uint8Array(await blob.arrayBuffer()), side);
  if (problem !== null) throw new Error(problem);
  return blob;
}

/** {@link fetchCheckedImage}, decoded. */
export async function fetchImageBitmap(url: string, side?: number): Promise<ImageBitmap> {
  const blob = await fetchCheckedImage(url, undefined, side);
  return createImageBitmap(blob);
}
