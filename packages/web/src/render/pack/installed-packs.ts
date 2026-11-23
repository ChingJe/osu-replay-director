/**
 * The style packs installed on this computer, as the page knows them: the list the main process
 * gave (`stylePacks.list`) and the registry of styles made of it, the application's own styles
 * first and the packs after them. Everything that resolves an element's style (loading a
 * project, the inspector, the HUD) reads {@link currentStyles}, so a pack installed or removed
 * takes effect at once; the parts that keep a result of it compare the list (it is a new array
 * each time).
 */

import { BUILTIN_PACKS, BUILTIN_STYLES, packStyleDefinition, registryWithPacks } from '@ord/core';
import type { InstalledStylePack, StyleRegistry } from '@ord/core';
import { retainPackResources } from './pack-resources.ts';
import type { PackSource } from './pack-resources.ts';

let packs: readonly InstalledStylePack[] = [];
let registry: StyleRegistry = BUILTIN_STYLES;
const listeners = new Set<() => void>();

/** Replaces the list of installed packs; the registry is made again. */
export function setInstalledPacks(next: readonly InstalledStylePack[]): void {
  packs = next;
  retainPackResources(new Set(next.map((pack) => pack.sha256)));
  registry = registryWithPacks(
    BUILTIN_STYLES,
    next.map((pack) => packStyleDefinition(pack.manifest, pack.needs, pack.sha256)),
  );
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` each time the list of installed packs is replaced; returns what stops it. */
export function onInstalledPacksChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The installed packs, by name. */
export function installedPacks(): readonly InstalledStylePack[] {
  return packs;
}

/** Every style an element can have now: the application's own and those of the installed packs. */
export function currentStyles(): StyleRegistry {
  return registry;
}

/**
 * The pack behind style id `styleId`: an installed one (an installed pack wins over a built-in
 * pack of the same id), else one of the application's own, with `sha256` null; undefined when
 * the id is no pack's (a skin style, an unknown id). Callers check the pack's type themselves.
 */
export function packSourceOf(styleId: string): PackSource | undefined {
  const installed = packs.find((entry) => entry.manifest.id === styleId);
  if (installed !== undefined) return { sha256: installed.sha256, manifest: installed.manifest };
  const builtin = BUILTIN_PACKS.find((entry) => entry.manifest.id === styleId);
  return builtin === undefined ? undefined : { sha256: null, manifest: builtin.manifest };
}
