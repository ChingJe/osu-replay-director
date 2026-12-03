/**
 * The pixel size of the pictures the monitor frames (a player's own avatar or cover), read once
 * from the file's own bytes through the asset protocol: the framing of a picture depends on how it
 * overflows its frame.
 */

/** How many sizes are kept (a project uses a handful of pictures). */
const KEPT = 64;

const sizes = new Map<string, { w: number; h: number } | null>();

/**
 * The size of the picture `sha256`, or undefined while it loads (`loaded` is called once it has,
 * or once it is known to be unreadable).
 */
export function pictureSizeOf(
  sha256: string,
  loaded: () => void,
): { w: number; h: number } | undefined {
  if (sizes.has(sha256)) return sizes.get(sha256) ?? undefined;
  if (sizes.size >= KEPT) sizes.clear();
  sizes.set(sha256, null);
  const image = new Image();
  image.addEventListener('load', () => {
    if (image.naturalWidth > 0)
      sizes.set(sha256, { w: image.naturalWidth, h: image.naturalHeight });
    loaded();
  });
  image.src = `ord://asset/${sha256}`;
  return undefined;
}
