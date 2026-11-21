/** Fetching a skin's or a beatmap's picture, refusing one too large to decode safely. */

import { imageSizeProblem } from '@ord/core';
import { fetchOk } from './fetch.ts';

/**
 * Fetches and decodes the picture at `url`. Rejects when it cannot be fetched or decoded, and
 * before decoding when it is beyond the limits of pictures (see `imageSizeProblem`): a picture
 * inside an imported skin or beatmap is somebody else's file, and decoding one of enormous size
 * would exhaust the page's memory.
 */
export async function fetchImageBitmap(url: string): Promise<ImageBitmap> {
  const blob = await (await fetchOk(url)).blob();
  const problem = imageSizeProblem(new Uint8Array(await blob.arrayBuffer()));
  if (problem !== null) throw new Error(problem);
  return createImageBitmap(blob);
}
