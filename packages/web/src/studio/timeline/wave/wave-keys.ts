/**
 * How the keys of the waveform store name a file of the asset folder: `asset:<key>` (a sound
 * file, whole) or `asset:<key>:<track>` (a sound track of a container), followed by what is
 * measured. The store drops what it kept for a file by this name when the file's content
 * changes.
 */

/** The name of the sound of the asset `key`, or of the sound track `track` of a container. */
export function assetWaveName(key: string, track: number | null = null): string {
  return track === null ? `asset:${key}` : `asset:${key}:${track}`;
}

/** Whether the store key `waveKey` is made from the name of the sound of the asset `key`. */
export function isWaveKeyOfAsset(waveKey: string, key: string): boolean {
  const name = assetWaveName(key);
  return waveKey.startsWith(name) && (waveKey[name.length] === ':' || waveKey[name.length] === '@');
}
