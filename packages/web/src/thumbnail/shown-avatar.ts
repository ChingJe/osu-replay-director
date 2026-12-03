/** Which picture a thumbnail shows as the player's avatar, and how it is framed. */

import type { PictureFrame, ThumbnailDesign } from '@ord/core';
import type { Picture } from './render-shapes.ts';

/**
 * The avatar the thumbnail shows: the picture its design chose (with its framing; none at all when
 * the design switched the avatar off) or, with no choice, the player's own from the website.
 * `picture` null draws the initials.
 */
export function shownAvatar(
  design: Readonly<Pick<ThumbnailDesign, 'player'>>,
  pictures: { readonly avatar: Picture | null; readonly assets: ReadonlyMap<string, Picture> },
): { picture: Picture | null; frame: PictureFrame | null; sha256: string | null } {
  const own = design.player?.avatar;
  if (own === undefined) return { picture: pictures.avatar, frame: null, sha256: null };
  if (own.asset === null) return { picture: null, frame: null, sha256: null };
  return {
    picture: pictures.assets.get(own.asset.sha256) ?? null,
    frame: own.frame,
    sha256: own.asset.sha256,
  };
}
