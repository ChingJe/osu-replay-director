/**
 * The covers of the best scores a results card lists once the user changed the list. The play's
 * scene data downloads only the covers of the rows in view around the place the website gives
 * this play; a card that left scores off, put one at the top or added one has other rows in view.
 * Their covers are downloaded here (from the picture host, not the API) and put into the card's
 * own data.
 */

import { shownTopPlays, topPlayCoverUrls } from '@ord/core';
import type { PictureRef, SceneData } from '@ord/core';
import { pictureMap } from '../playback/online-pictures.ts';

/**
 * `data` of a card with the covers of the scores it lists: as it is for a card with no best scores
 * of its own, else with the pictures the rows in view lack added (those that can be had).
 */
export async function withOwnCovers(
  data: SceneData,
  covers: (urls: readonly string[]) => Promise<PictureRef[]>,
): Promise<SceneData> {
  if (data.topPlays === undefined) return data;
  const missing = topPlayCoverUrls(shownTopPlays(data)).filter(
    (url) => data.pictures[url] === undefined,
  );
  if (missing.length === 0) return data;
  const found = await covers(missing);
  return found.length === 0
    ? data
    : { ...data, pictures: { ...data.pictures, ...pictureMap(found) } };
}
