/**
 * The pixel size of the pictures a player's own avatar or cover can be (the library's files),
 * read once from the file's own bytes through the asset protocol: the framing of a picture depends
 * on how it overflows its frame.
 */

/** How many sizes are kept (a project uses a handful of pictures). */
const KEPT = 64;

const sizes = new Map<string, { w: number; h: number } | null>();
/** Who asked for the size of a picture that is still loading. */
const waiting = new Map<string, (() => void)[]>();

/**
 * The size of the picture `sha256`, or undefined while it loads (`loaded` is called once it has,
 * or once it is known to be unreadable; every caller that asked while it loaded is told).
 */
export function pictureSizeOf(
  sha256: string,
  loaded: () => void,
): { w: number; h: number } | undefined {
  if (sizes.has(sha256)) {
    const known = sizes.get(sha256) ?? undefined;
    waiting.get(sha256)?.push(loaded);
    return known;
  }
  if (sizes.size >= KEPT) sizes.clear();
  sizes.set(sha256, null);
  waiting.set(sha256, [loaded]);
  const image = new Image();
  const done = (): void => {
    if (image.naturalWidth > 0)
      sizes.set(sha256, { w: image.naturalWidth, h: image.naturalHeight });
    const askers = waiting.get(sha256) ?? [];
    waiting.delete(sha256);
    for (const asker of askers) asker();
  };
  image.addEventListener('load', done);
  image.addEventListener('error', done);
  image.src = `ord://asset/${sha256}`;
  return undefined;
}
