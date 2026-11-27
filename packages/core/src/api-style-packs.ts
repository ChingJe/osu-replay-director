/**
 * Style packs over IPC: the `stylePacks.*` channels and event of `IpcContract` (see `api.ts`).
 *
 * The main process keeps the installed packs in the user's data folder (not in the library: a
 * pack belongs to the user's program, like its settings). It reads `.ordstyle` files itself: the
 * page names a file to install by a token the main process gave for it (a file picked in its
 * open dialog) and never receives a path back. Installing is two steps:
 * `stylePacks.previewInstall` reads and checks the whole file and writes nothing;
 * `stylePacks.install` reads and checks it again, and refuses it if it is no longer the file
 * previewed (by its SHA-256). A pack that fails any check is not installed at all.
 *
 * A pack's pictures and fonts are served to the page as `ord://style/<sha256>/<file>`; its
 * checked `style.json` comes with the list.
 */

import type { EmptyRequest } from './api.ts';
import type { StyleNeed } from './styles/registry.ts';
import type { StylePackManifest } from './style-packs/types.ts';

/** An installed style pack. */
export interface InstalledStylePack {
  /** The SHA-256 of its `.ordstyle` file: its content, and where it is kept. */
  sha256: string;
  /** Its checked `style.json`. */
  manifest: StylePackManifest;
  /** What it needs, derived from what it reads. */
  needs: StyleNeed[];
}

/**
 * How a pack in a file compares with the one installed under the same id: `new` (none is),
 * `same` (the very same file), `newer`, `older` (by the packs' versions) or `other` (the same
 * version, other content).
 */
export type StylePackRelation = 'new' | 'same' | 'newer' | 'older' | 'other';

/** What a `.ordstyle` file holds, read and checked, for the user to confirm the install. */
export type StylePackInstallPreview =
  | {
      ok: true;
      fileName: string;
      bytes: number;
      /** The SHA-256 of the whole file, hex: the install checks the file is still this one. */
      sha256: string;
      /** Its checked `style.json`. */
      manifest: StylePackManifest;
      needs: StyleNeed[];
      /** The pack installed under the same id, if any. */
      installed: { version: string; sha256: string } | null;
      relation: StylePackRelation;
    }
  | {
      ok: false;
      fileName: string;
      /** What is wrong, each as `where: what`, at most 20. */
      errors: string[];
      /** How many more problems there were. */
      omitted: number;
    };

export interface StylePackChannels {
  /** The installed packs, by name. */
  'stylePacks.list': { request: EmptyRequest; response: InstalledStylePack[] };
  /**
   * Shows the open dialog for one `.ordstyle` file; a token that names the file chosen, or
   * null when cancelled.
   */
  'stylePacks.pickFile': { request: EmptyRequest; response: string | null };
  /**
   * Reads and checks the `.ordstyle` file `token` names and writes nothing; a file that is not
   * a usable pack answers `ok: false` with every problem found. NOT_FOUND for a token the main
   * process no longer knows.
   */
  'stylePacks.previewInstall': { request: { token: string }; response: StylePackInstallPreview };
  /**
   * Reads and checks the file again and installs it. When another pack of the same id is
   * installed, `replace` must be true (the user chose to use the file's); the other pack's files
   * stay where they are for the layout presets and queued jobs that name them. BAD_REQUEST when
   * the file is no longer the one previewed (`sha256` is the preview's), is not a usable pack, or
   * `replace` is needed and false.
   */
  'stylePacks.install': {
    request: { token: string; sha256: string; replace: boolean };
    response: InstalledStylePack;
  };
  /** Uninstalls the pack `id` (elements that use it fall back to their type's default style). */
  'stylePacks.remove': { request: { id: string }; response: null };
}

export const STYLE_PACK_IPC_CHANNELS = [
  'stylePacks.list',
  'stylePacks.pickFile',
  'stylePacks.previewInstall',
  'stylePacks.install',
  'stylePacks.remove',
] as const satisfies readonly (keyof StylePackChannels)[];

/** The `stylePacks.*` events; part of `IpcEvents`. */
export interface StylePackEvents {
  /** A pack was installed or removed: lists of them are stale. */
  'stylePacks.changed': Record<string, never>;
}
