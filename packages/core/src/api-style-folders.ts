/**
 * Folders of styles over IPC: the `styleFolders.*` channels and event of `IpcContract` (see
 * `api.ts`).
 *
 * The person edits a folder of styles with whatever they like (an editor, a script); the main
 * process watches it, checks it and keeps every usable version of it as a draft: an ordinary
 * style pack whose id carries the content hash (see `style-packs/draft-id.ts`). The page never
 * sees a path. A folder is chosen by the person in a dialog of the main process and is known to
 * the page by the 32-hex id of its **link**; the page only replaces, in the project that is
 * open, the ids of the drafts of a link's family with the version the link shows now.
 *
 * Whatever the page needs is in the link's {@link StyleFolderState}, sent whole with a higher
 * `revision` at every change and again every few seconds while the folder is watched, so the page
 * never has to rely on having received every event: it takes any state whose revision is higher
 * than the one it has.
 */

import type { InstalledStylePack } from './api-style-packs.ts';
import type { StyledType } from './styles/element-types.ts';

/** A version of a watched folder: the draft id of each place that holds a style, in the order it was made. */
export interface StyleFolderVersion {
  /** 1 for the first usable version of the link, one more for each after it. */
  number: number;
  /** The draft id by place; `''` is the folder itself (a folder of one style). */
  styles: Record<string, string>;
}

/** What the page knows of a watched folder. */
export interface StyleFolderState {
  /** The link: 32 hex digits, made when the folder was linked. */
  link: string;
  /** The folder's name (its last part; never a path). */
  name: string;
  /** The type of the style the folder holds. */
  type: StyledType;
  /** Rises by one with every change of anything here. */
  revision: number;
  /** The latest usable versions (at most 20), the newest last. */
  versions: StyleFolderVersion[];
  /** The `number` of the version the link shows now. */
  shown: number;
  /** Every draft id the link has made, by place, for the page to tell which ids are the link's. */
  families: Record<string, string[]>;
  /** What is wrong with the folder now, a line each (the lines `--style-check` prints), and the notes of this feature. */
  problems: string[];
  /** How many more problems there were than `problems` lists. */
  omitted: number;
}

/** What `styleFolders.create` and `styleFolders.open` answer. */
export type StyleFolderLinkAnswer =
  { status: 'cancelled' } | { status: 'linked'; state: StyleFolderState };

/** What `styleFolders.open` answers. */
export type StyleFolderOpenAnswer =
  | StyleFolderLinkAnswer
  /** The folder has problems, or holds more than one style: nothing is linked. */
  | { status: 'refused'; name: string; problems: string[]; omitted: number }
  /** The folder holds a style of another type than the one asked for. */
  | { status: 'wrongType'; name: string; type: StyledType };

/** What `styleFolders.useVersion` answers. */
export type StyleFolderUseAnswer =
  | { status: 'done'; state: StyleFolderState }
  /**
   * The folder has changes that are in no version, or was saved to while the version was being
   * written; `replace: true` replaces what the folder holds at that moment. Nothing newer is ever
   * replaced.
   */
  | { status: 'unsaved' }
  /** The link was paused or stopped before anything was written: the folder is as it was. */
  | { status: 'notWritten' };

export interface StyleFolderChannels {
  /**
   * Asks where to make a new folder of styles (a save dialog), starting from the style `from`
   * (a built-in or installed style id), writes it there and links it. `cancelled` when the
   * dialog is. BAD_REQUEST when the place is not free or `from` is not a style that can start a
   * folder.
   */
  'styleFolders.create': { request: { from: string }; response: StyleFolderLinkAnswer };
  /**
   * Asks which folder to open (a folder dialog) and links it when it holds one usable style of
   * `type`. A folder is never linked twice to the same project.
   */
  'styleFolders.open': { request: { type: StyledType }; response: StyleFolderOpenAnswer };
  /**
   * Says which project the page has open: its id, or null for none or one that has no file yet
   * (a draft). The links of other projects pause; the answer is the states of this project's
   * links. With `carry` the links that are followed now go with the page to the project `project`
   * (its file got an id, or it was saved as another project); a draft project's links end when
   * the page leaves it.
   */
  'styleFolders.follow': {
    request: { project: string | null; carry: boolean };
    response: StyleFolderState[];
  };
  /** Shows the version `number` of the link (a click on `‹` or `›`). BAD_REQUEST for a number that is not listed. */
  'styleFolders.show': {
    request: { link: string; number: number };
    response: StyleFolderState;
  };
  /**
   * Writes the version `number` of the link back into the folder, for whoever edits it to go on
   * from there. When the folder has changes that are in no version and `replace` is false,
   * nothing is written and the answer is `unsaved`.
   */
  'styleFolders.useVersion': {
    request: { link: string; number: number; replace: boolean };
    response: StyleFolderUseAnswer;
  };
  /** Stops watching the link; what was made stays in the projects that use it. */
  'styleFolders.stop': { request: { link: string }; response: null };
  /** Asks where to save the shown version as a `.ordstyle` file and writes it; its name, or null when cancelled. */
  'styleFolders.saveAs': { request: { link: string }; response: string | null };
  /**
   * Makes the shown version into a `.ordstyle` file for the install dialog: a token that names
   * it, for `stylePacks.previewInstall` and `stylePacks.install`. The file is removed when the
   * link ends.
   */
  'styleFolders.offer': { request: { link: string }; response: string };
  /** The drafts the page does not have yet (its ids are `except`), as installed packs are listed. */
  'styleFolders.drafts': {
    request: { except: string[] };
    response: InstalledStylePack[];
  };
}

export const STYLE_FOLDER_IPC_CHANNELS = [
  'styleFolders.create',
  'styleFolders.open',
  'styleFolders.follow',
  'styleFolders.show',
  'styleFolders.useVersion',
  'styleFolders.stop',
  'styleFolders.saveAs',
  'styleFolders.offer',
  'styleFolders.drafts',
] as const satisfies readonly (keyof StyleFolderChannels)[];

/** The `styleFolders.*` events; part of `IpcEvents`. */
export interface StyleFolderEvents {
  /** A link changed, or is sent again (every few seconds while it is watched). */
  'styleFolders.changed': StyleFolderState;
}

/** A request's `except` list holds at most this many ids. */
export const MAX_DRAFT_EXCEPT = 20_000;
/** A link: 32 lower-case hex digits. */
export const STYLE_FOLDER_LINK = /^[0-9a-f]{32}$/;
