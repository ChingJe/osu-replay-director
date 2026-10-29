/** `.ordprofile` files of test profiles (see `profiles.ts`), made in memory. */
import { createHash } from 'node:crypto';
import { assetEntryName } from '../packages/core/src/index.ts';
import type { Profile } from '../packages/core/src/index.ts';
import { makeZip } from './archives.ts';
import type { ZipEntry } from './archives.ts';

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The `.ordprofile` bytes of `profile` and its files (by hash), plus any `extra` entries. */
export function profileArchive(
  profile: unknown,
  files: ReadonlyMap<string, Uint8Array> = new Map(),
  extra: readonly ZipEntry[] = [],
): Buffer {
  const entries: ZipEntry[] = [
    { name: 'profile.json', data: JSON.stringify(profile), deflate: true },
  ];
  for (const asset of (profile as Profile).assets ?? []) {
    const data = files.get(asset.sha256);
    if (data !== undefined) entries.push({ name: assetEntryName(asset), data });
  }
  return makeZip([...entries, ...extra]);
}
