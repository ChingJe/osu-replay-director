/**
 * The style packs installed on this computer, as the page knows them: the list the main process
 * gave (`stylePacks.list`) and the registry of styles made of it, the application's own styles
 * first and the packs after them. Everything that resolves an element's style reads
 * {@link currentStyles}, so a pack installed or removed takes effect at once.
 *
 * The drafts of the style folders the page follows (`styleFolders.drafts`) are ordinary packs
 * too: {@link installedPacks} and the registry hold both (an installed pack wins where an id is
 * in both). A draft never changes, so the page keeps one for as long as it runs, and lets go of
 * its pictures and fonts when nothing draws from it (`retainPackResources`).
 */

import { BUILTIN_PACKS, BUILTIN_STYLES, packStyleDefinition, registryWithPacks } from '@ord/core';
import type { InstalledStylePack, StyleRegistry } from '@ord/core';
import { packKey, retainPackResources } from './pack-resources.ts';
import type { PackSource } from './pack-resources.ts';

const BUILTIN_SOURCES: ReadonlyMap<string, PackSource> = new Map(
  BUILTIN_PACKS.map(({ manifest }) => [manifest.id, { sha256: null, manifest }]),
);

let installed: readonly InstalledStylePack[] = [];
let drafts: readonly InstalledStylePack[] = [];
let packs: readonly InstalledStylePack[] = [];
/** The drafts whose pictures and fonts are kept while nothing draws from them: what the folders show now. */
let held: ReadonlySet<string> = new Set();
let registry: StyleRegistry = BUILTIN_STYLES;
const listeners = new Set<() => void>();
const installedListeners = new Set<() => void>();

/** Makes the list and the registry of the installed packs and the drafts the installed ones do not replace. */
function rebuild(): void {
  const taken = new Set(installed.map((pack) => pack.manifest.id));
  packs = [...installed, ...drafts.filter((pack) => !taken.has(pack.manifest.id))];
  retainPackResources(
    new Set([
      ...installed.map(packKey),
      ...drafts.filter((pack) => held.has(pack.manifest.id)).map(packKey),
    ]),
  );
  registry = registryWithPacks(
    BUILTIN_STYLES,
    packs.map((pack) => packStyleDefinition(pack.manifest, pack.needs, pack.sha256)),
  );
  for (const listener of [...listeners]) listener();
}

let unread = false;

/** Replaces the list of installed packs; the registry is made again (the drafts stay). */
export function setInstalledPacks(next: readonly InstalledStylePack[]): void {
  installed = next;
  unread = false;
  rebuild();
  for (const listener of [...installedListeners]) listener();
}

/** The list stays as it was, and whoever shows it says that it could not be read. */
export function setInstalledPacksUnread(): void {
  unread = true;
  rebuild();
}

export function installedPacksUnread(): boolean {
  return unread;
}

/** Names the drafts whose pictures and fonts are kept (the versions the style folders show now). */
export function holdDrafts(ids: ReadonlySet<string>): void {
  held = ids;
}

/**
 * Adds drafts of style folders the page did not have yet (one it has is not added again). They
 * are told to whoever is listening only when something is new.
 */
export function addDraftPacks(added: readonly InstalledStylePack[]): void {
  const known = new Set(drafts.map((pack) => pack.manifest.id));
  const fresh = added.filter((pack) => !known.has(pack.manifest.id));
  if (fresh.length === 0) return;
  drafts = [...drafts, ...fresh];
  rebuild();
}

/** The ids of the drafts the page has (what `styleFolders.drafts` is told it has). */
export function draftIds(): string[] {
  return drafts.map((pack) => pack.manifest.id);
}

/**
 * Whether `styleId` is a draft of a style folder: one the page has, and no installed pack's. It
 * tells the installed packs, which the picker and the removal of packs are for, from drafts.
 */
export function isDraftStyle(styleId: string): boolean {
  return (
    !installed.some((pack) => pack.manifest.id === styleId) &&
    drafts.some((pack) => pack.manifest.id === styleId)
  );
}

/**
 * Calls `listener` each time the list of installed packs is replaced, not when a draft is added
 * (what only the installed packs matter for, as the layout presets that use them); returns what
 * stops it.
 */
export function onInstalledListChanged(listener: () => void): () => void {
  installedListeners.add(listener);
  return () => installedListeners.delete(listener);
}

/** Calls `listener` each time the packs the page can draw change (installed, or a draft added); returns what stops it. */
export function onInstalledPacksChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The installed packs and the drafts of the style folders, by name; a new array each time they
 * change, so what keeps a result made of the list compares it by identity.
 */
export function installedPacks(): readonly InstalledStylePack[] {
  return packs;
}

/** The installed pack or draft of the style `id`; undefined for none. */
export function installedPack(id: string): InstalledStylePack | undefined {
  return packs.find((pack) => pack.manifest.id === id);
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
  const known = installedPack(styleId);
  if (known !== undefined) return { sha256: known.sha256, manifest: known.manifest };
  return BUILTIN_SOURCES.get(styleId);
}

/** The packs that draw `clips`, each once: what has to be loaded before a frame of them is right. */
export function packSourcesOf(clips: readonly { readonly styleId: string }[]): PackSource[] {
  const ids = new Set(clips.map((clip) => clip.styleId));
  return [...ids].map(packSourceOf).filter((source) => source !== undefined);
}
