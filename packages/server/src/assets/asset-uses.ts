/** What of the asset folder is in use now, and why a file that is not removed stays. */

import { stat } from 'node:fs/promises';
import type { AssetInfo, KeptAsset } from '@ord/core';
import type { LinkRegistry } from '../media/link-registry.ts';
import type { AssetFiles } from './asset-files.ts';
import { keptByGrace, keptInUse } from './asset-grace.ts';

/** What is in use, as read once. */
export interface Uses {
  readonly used: ReadonlySet<string>;
  /** Why any file may be in use; null when that can be told. */
  readonly unsure: string | null;
  /** The state of the writes before the reading; null when writes are not counted. */
  readonly version: string | null;
}

/** See `AssetLibraryOptions` for `inUse` and `usesChanged`. */
interface UseSources {
  readonly files: AssetFiles;
  readonly links: LinkRegistry;
  inUse(): Promise<Iterable<string>>;
  usesChanged(): number | undefined;
  whyNotCleaned(): Promise<string | null>;
}

export class AssetUseReader {
  readonly #sources: UseSources;

  constructor(sources: UseSources) {
    this.#sources = sources;
  }

  #version(): string | null {
    const changed = this.#sources.usesChanged();
    return changed === undefined ? null : `${changed} ${this.#sources.links.changes}`;
  }

  /** `last` while nothing was written since it was read, else what is in use now. */
  async again(keep: Iterable<string>, last: Uses): Promise<Uses> {
    const same = last.version !== null && last.version === this.#version();
    return same ? last : this.read(keep);
  }

  async read(keep: Iterable<string>): Promise<Uses> {
    // Before the reading: a write during it is then met by the next look.
    const version = this.#version();
    const used = new Set([...keep, ...(await this.#sources.inUse())]);
    // Before the check: a list that is damaged between the two is then not taken for an empty one.
    const links = await this.#sources.links.links().catch(() => null);
    const unsure = await this.#sources.whyNotCleaned();
    if (unsure === null) {
      // The copy a link reads is in use as long as the link is.
      for (const link of (links ?? (await this.#sources.links.links())).values()) {
        if (link.copy !== null) used.add(link.copy);
      }
    }
    return { used, unsure, version };
  }

  /** Why `asset` stays by `uses`; null when nothing uses it and it is old enough to go. */
  async whyKept(asset: AssetInfo, uses: Uses, now: number): Promise<KeptAsset | null> {
    if (uses.used.has(asset.sha256)) return keptInUse(asset.sha256);
    if (uses.unsure !== null) return keptInUse(asset.sha256, uses.unsure);
    try {
      const sinceMs =
        asset.linked === true
          ? Date.parse((await this.#sources.links.link(asset.sha256))?.linkedAt ?? '')
          : (await stat(this.#sources.files.file(asset))).mtimeMs;
      return keptByGrace(asset.sha256, sinceMs, now);
    } catch {
      // Not readable now: kept rather than removed.
      return keptInUse(asset.sha256);
    }
  }
}
