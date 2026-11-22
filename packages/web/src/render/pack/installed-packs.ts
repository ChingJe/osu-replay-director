/**
 * The style packs installed on this computer, as the page knows them: the list the main process
 * gave (`stylePacks.list`) and the registry of styles made of it, the application's own styles
 * first and the packs after them. Everything that resolves an element's style (loading a
 * project, the inspector, the HUD) reads {@link currentStyles}, so a pack installed or removed
 * takes effect at once; the parts that keep a result of it compare the list (it is a new array
 * each time).
 */

import { BUILTIN_STYLES, packStyleDefinition, registryWithPacks } from '@ord/core';
import type { InstalledStylePack, StyleRegistry } from '@ord/core';
import { retainPackResources } from './pack-resources.ts';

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
