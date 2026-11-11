/**
 * Where the page learns that what a key of the asset folder names is not what it was. A file the
 * library holds is named by the hash of its content and never changes; a file the library only
 * points to is named by a link key that stays when the original is replaced and accepted, or
 * found again at another place. Every cache of the page that is keyed by an asset key (a
 * thumbnail, a size, a waveform, the bytes of a file) registers here with a function that drops
 * what it holds for a key, and the catalogue of files calls `assetContentChanged` when it sees a
 * linked file's content or state change, so that none of them serves the old file.
 */

const droppers = new Set<(key: string) => void>();

/**
 * Registers `drop`, which a cache gives to let go of what it holds for an asset key (including
 * work still going on for it). Returns what stops the registration, for a cache that does not
 * live as long as the page.
 */
export function onAssetContentChanged(drop: (key: string) => void): () => void {
  droppers.add(drop);
  return () => droppers.delete(drop);
}

/** Tells every registered cache that the content behind the asset key `key` is not what it was. */
export function assetContentChanged(key: string): void {
  for (const drop of [...droppers]) drop(key);
}
