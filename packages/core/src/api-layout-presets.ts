/**
 * Layout presets over IPC: the `layoutPresets.*` channels and events of `IpcContract` (see `api.ts`).
 *
 * The main process keeps the user's layout presets in the library folder, one `layout-presets/<id>.json` each
 * (the format of `layout-preset.json` in an `.ordlayout` file; the files a layout preset packs are kept in
 * the library's asset folder, by their hash). It reads and writes `.ordlayout` files itself: the
 * page names a layout preset by id, and a file to import by a token the main process gave for it (for
 * a file picked in its open dialog, or dropped on the page); it never receives a path back.
 *
 * Importing is two steps: `layoutPresets.previewImport` reads and checks the whole file and writes
 * nothing; `layoutPresets.import` reads and checks it again, refuses it if it is no longer the file
 * previewed (by its SHA-256), and only then writes the files and the layout preset.
 */

import type { EmptyRequest } from './api.ts';
import type { LayoutPreset, LayoutPresetPart } from './layout-presets/layout-preset.ts';

/** A layout preset's id in the library: lower-case letters, digits and dashes. */
export const LAYOUT_PRESET_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Most layout presets the library keeps. */
export const MAX_LAYOUT_PRESETS = 200;

/** A layout preset of the library that a newer version of the application wrote, or that is too large to read. */
export interface NewerLayoutPreset {
  id: string;
  /** Null when this version does not find one in the file. */
  name: string | null;
  /** Why it is not listed (a sentence for the user); absent for one of a newer version. */
  problem?: string;
}

/**
 * A layout preset of the library that an earlier version saved and that uses style packs, as the
 * file holds it (format version 1, not upgraded): the page upgrades it by the packs installed.
 */
export interface PendingLayoutPresetUpgrade {
  id: string;
  layoutPreset: unknown;
}

/** A layout preset of the library. */
export interface StoredLayoutPreset {
  id: string;
  /** When it was last saved, ms since 1970-01-01 UTC. */
  modifiedAt: number;
  layoutPreset: LayoutPreset;
}

/**
 * A style pack an `.ordlayout` file carries, and what the importing user has of it: `new` (not
 * installed: importing installs it), `same` (installed, the same file), or `conflict` (another
 * version or file under the same id: the user chooses which the layout preset uses).
 */
export interface LayoutPresetImportStylePack {
  id: string;
  /** The pack's name for the dialog. */
  name: string;
  /** The version the file carries. */
  version: string;
  sha256: string;
  state: 'new' | 'same' | 'conflict';
  /** The version installed under the id; null unless `state` is `conflict` or `same`. */
  installedVersion: string | null;
}

/** What the user chose for a style pack whose id is installed in another version. */
export type StylePackChoice = 'preset' | 'mine';

/** What an `.ordlayout` file holds, read and checked, for the user to choose what to import. */
export interface LayoutPresetImportPreview {
  /** The file's name (without its folder). */
  fileName: string;
  /** The file's size, bytes. */
  bytes: number;
  /** The layout preset. */
  layoutPreset: LayoutPreset;
  /** The SHA-256 of the whole file, hex: the import checks the file is still this one. */
  sha256: string;
  /** The skin the layout preset names when the library has no skin of that name; else null. */
  missingSkin: string | null;
  /** Whether ffmpeg is set up (the layout preset's export settings may ask for it). */
  ffmpegReady: boolean;
  /**
   * The styles the layout preset names that this version does not have and no pack in the file
   * provides (by id, each once): their elements and scenes show in their type's default style.
   */
  unknownStyles: string[];
  /**
   * The style packs the file carries (each checked as an install checks it): the import
   * installs the new ones the chosen parts use.
   */
  stylePacks: LayoutPresetImportStylePack[];
}

/** What an import wrote. */
export interface LayoutPresetImportResult {
  /** The layout preset with the parts chosen (and the files they use). */
  layoutPreset: LayoutPreset;
  /** The new layout preset of the library; null when it was only applied (`name` null). */
  stored: StoredLayoutPreset | null;
}

export interface LayoutPresetChannels {
  /** The library's layout presets, by name. Files that are not readable layout presets are left out. */
  'layoutPresets.list': { request: EmptyRequest; response: StoredLayoutPreset[] };
  /** Those `list` leaves out because a newer version wrote them or they are too large: they are only shown. */
  'layoutPresets.listNewer': { request: EmptyRequest; response: NewerLayoutPreset[] };
  /** One layout preset; NOT_FOUND when there is none of that id. */
  'layoutPresets.get': { request: { id: string }; response: StoredLayoutPreset };
  /**
   * Saves `layoutPreset` (it must pass `checkLayoutPreset`, with every file it packs already in the
   * library) under `id`, in place of the one there, or as a new layout preset when `id` is null.
   * BAD_REQUEST when the library already has `MAX_LAYOUT_PRESETS` and this one is new; NOT_FOUND when
   * a file it packs is not in the library.
   */
  'layoutPresets.save': {
    request: { id: string | null; layoutPreset: LayoutPreset };
    response: StoredLayoutPreset;
  };
  /**
   * The layout presets that an earlier version saved and that use style packs, as the files hold
   * them: the main process upgrades them as it reads them but knows only its own styles, so the
   * page upgrades them with the packs installed and has them written back (`writeUpgraded`).
   */
  'layoutPresets.pendingUpgrades': {
    request: EmptyRequest;
    response: PendingLayoutPresetUpgrade[];
  };
  /**
   * Writes `layoutPreset` (the upgraded preset `id`; it must pass `checkLayoutPreset`) in place of
   * the file of the earlier format, which stays beside it as `<id>.json.v1-backup`. It is no edit:
   * the file keeps the time it was saved last. Resolves false, writing nothing, when the file is
   * no longer of the earlier format; BAD_REQUEST when it is not that file's preset.
   */
  'layoutPresets.writeUpgraded': {
    request: { id: string; layoutPreset: LayoutPreset };
    response: boolean;
  };
  /** Renames a layout preset (1–80 characters). */
  'layoutPresets.rename': { request: { id: string; name: string }; response: StoredLayoutPreset };
  /** Saves a copy of a layout preset as a new one, named "<name> copy". */
  'layoutPresets.duplicate': { request: { id: string }; response: StoredLayoutPreset };
  /** Moves a layout preset's file to the system's trash. */
  'layoutPresets.delete': { request: { id: string }; response: null };
  /**
   * Shows the save dialog and writes the layout preset `id` with only `parts` (and the files they use)
   * as an `.ordlayout` file; `author` replaces the layout preset's author in the file. Resolves to the
   * file's name, or null when the dialog was cancelled.
   */
  'layoutPresets.exportFile': {
    request: { id: string; parts: LayoutPresetPart[]; author: string };
    response: string | null;
  };
  /**
   * Shows the open dialog for one `.ordlayout` file; a token that names the file chosen, or
   * null when cancelled.
   */
  'layoutPresets.pickFile': { request: EmptyRequest; response: string | null };
  /**
   * A token for a file dropped on the page, by the path the preload read from it (only
   * `OrdBridge.dropLayoutPresetFile` calls it): an absolute
   * path on this computer (a relative path, a path on a network share or one with NUL is a bad
   * request).
   */
  'layoutPresets.dropFile': { request: { path: string }; response: string };
  /**
   * Reads and checks the `.ordlayout` file `token` names and writes nothing. INVALID_ARCHIVE
   * (with what is wrong) for anything that is not a valid layout preset file; NOT_FOUND for a token
   * the main process no longer knows.
   */
  'layoutPresets.previewImport': {
    request: { token: string };
    response: LayoutPresetImportPreview;
  };
  /**
   * Reads and checks the file again, then installs the style packs the chosen `parts` use that
   * are not installed (and, for a pack installed in another version, the one `stylePacks[id]`
   * chooses), writes the files the parts use and, unless `name` is null, a new layout preset of
   * those parts named `name`. BAD_REQUEST when the file is no longer the one previewed (`sha256`
   * is the preview's), or a pack in `conflict` has no choice.
   */
  'layoutPresets.import': {
    request: {
      token: string;
      sha256: string;
      parts: LayoutPresetPart[];
      name: string | null;
      stylePacks: Record<string, StylePackChoice>;
    };
    response: LayoutPresetImportResult;
  };
}

/** The names of {@link LayoutPresetChannels}; `IPC_CHANNELS` includes them. */
export const LAYOUT_PRESET_IPC_CHANNELS = [
  'layoutPresets.list',
  'layoutPresets.listNewer',
  'layoutPresets.get',
  'layoutPresets.save',
  'layoutPresets.pendingUpgrades',
  'layoutPresets.writeUpgraded',
  'layoutPresets.rename',
  'layoutPresets.duplicate',
  'layoutPresets.delete',
  'layoutPresets.exportFile',
  'layoutPresets.pickFile',
  'layoutPresets.dropFile',
  'layoutPresets.previewImport',
  'layoutPresets.import',
] as const satisfies readonly (keyof LayoutPresetChannels)[];

/** The `layoutPresets.*` events; part of `IpcEvents`. */
export interface LayoutPresetEvents {
  /** A layout preset was saved, renamed, added or deleted: lists of them are stale. */
  'layoutPresets.changed': Record<string, never>;
}
