/**
 * How the keys of the waveform store name a file of the asset folder: `asset:<key>` (a sound
 * file, whole) or `asset:<key>:<window>` (a container's sound, a window of it), followed by what
 * is measured. The store drops what it kept for a file by this name when the file's content
 * changes.
 */

/** The name of the sound of the asset `key` (and of the `window` of it that is shown, if any). */
export function assetWaveName(key: string, window: string | null = null): string {
  return window === null ? `asset:${key}` : `asset:${key}:${window}`;
}

/** Whether the store key `waveKey` is made from the name of the sound of the asset `key`. */
export function isWaveKeyOfAsset(waveKey: string, key: string): boolean {
  const name = assetWaveName(key);
  return waveKey.startsWith(name) && (waveKey[name.length] === ':' || waveKey[name.length] === '@');
}
