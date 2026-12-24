/** The profile picture of the player in the pictures that show what the osu! API adds. */

import { loadTexture } from '../scenes/scene-images.ts';
import type { StillPictures } from '../render/pack/still-pack.ts';

const PICTURE = new URL('./sample-avatar.jpg', import.meta.url).href;

/** Kept once it is loaded: it is small, and both pictures of the card use it. */
let kept: StillPictures | null = null;

export async function samplePictures(): Promise<StillPictures> {
  if (kept !== null) return kept;
  const texture = await loadTexture(PICTURE);
  if (texture === null) return { identity: 'none', of: () => null };
  kept = { identity: 'sample-avatar', of: () => ({ texture, slice: null }) };
  return kept;
}
