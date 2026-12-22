/** Telling a skin that a local installation no longer holds from one that cannot be read now. */

import { foldName } from '@ord/core';
import type { SkinAwayReason, SkinInfo, SkinPresence } from '@ord/core';
import type { SourceAdapter } from './source-adapter.ts';
import type { SourceEntry } from './source-entry.ts';

/** The names of an installation's skins, kept when it is no longer listed. */
export class SkinNames {
  private readonly names = new Map<string, string>();
  private cached: Promise<Map<string, string>> | null = null;
  private readonly adapter: SourceAdapter;

  constructor(adapter: SourceAdapter) {
    this.adapter = adapter;
  }

  remember(skins: readonly SkinInfo[]): void {
    const prefix = `${this.adapter.source}:`;
    for (const { id, name } of skins) this.names.set(foldName(id.slice(prefix.length)), name);
  }

  /** The name of the skin `id` when it was last listed, in this run or an earlier one. */
  async of(id: string): Promise<string | null> {
    const key = foldName(id);
    const seen = this.names.get(key);
    if (seen !== undefined) return seen;
    this.cached ??= this.adapter
      .cachedSkinNames()
      .then((names) => new Map([...names].map(([cachedId, name]) => [foldName(cachedId), name])));
    return (await this.cached).get(key) ?? null;
  }
}

function awayReason(entry: SourceEntry, off: boolean): SkinAwayReason {
  if (off && entry.path === null) return 'off';
  if (entry.problem !== null || entry.readFully) return 'unreadable';
  return entry.path !== null || entry.shownState() === 'scanning' ? 'reading' : 'unreadable';
}

/** Where the skin `id` of the installation `entry` stands; `off` when it is set not to be read. */
export async function localSkinPresence(
  entry: SourceEntry,
  names: SkinNames,
  id: string,
  off: boolean,
): Promise<SkinPresence> {
  const { items } = entry;
  const name = await names.of(id);
  if (name !== null && (await items?.skinReachable(id))) return { state: 'here', name };
  const lacking = entry.readFully && (await items?.lacksSkin(id));
  // Asked again: a new setting may have replaced the installation while it was looked at.
  if (lacking && entry.readFully) return { state: 'gone', name };
  return { state: 'away', name, reason: awayReason(entry, off) };
}
