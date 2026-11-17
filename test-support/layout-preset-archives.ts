/** `.ordlayout` files of test layout presets (see `layout-presets.ts`), made in memory. */
import { createHash } from 'node:crypto';
import { assetEntryName, stylePackEntryName } from '../packages/core/src/index.ts';
import type { LayoutPreset } from '../packages/core/src/index.ts';
import { makeZip } from './archives.ts';
import type { ZipEntry } from './archives.ts';

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The `.ordlayout` bytes of `layoutPreset` and its files (by hash), plus any `extra` entries. */
export function layoutPresetArchive(
  layoutPreset: unknown,
  files: ReadonlyMap<string, Uint8Array> = new Map(),
  extra: readonly ZipEntry[] = [],
  /** The `.ordstyle` files of the style packs, by the SHA-256 of each. */
  stylePacks: ReadonlyMap<string, Uint8Array> = new Map(),
): Buffer {
  const entries: ZipEntry[] = [
    { name: 'layout-preset.json', data: JSON.stringify(layoutPreset), deflate: true },
  ];
  for (const asset of (layoutPreset as LayoutPreset).assets ?? []) {
    const data = files.get(asset.sha256);
    if (data !== undefined) entries.push({ name: assetEntryName(asset), data });
  }
  for (const pack of (layoutPreset as LayoutPreset).stylePacks ?? []) {
    const data = stylePacks.get(pack.sha256);
    if (data !== undefined) entries.push({ name: stylePackEntryName(pack.sha256), data });
  }
  return makeZip([...entries, ...extra]);
}
