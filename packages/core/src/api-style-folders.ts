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
import type { StoredLayoutPreset } from './api-layout-presets.ts';
import type { LayoutPreset } from './layout-presets/layout-preset.ts';
import type { StyledType } from './styles/element-types.ts';

/**
 * A version of a watched folder: the draft id of each place that holds a style, in the order it
 * was made, and for a look the `layout.json` it came with.
 */
export interface StyleFolderVersion {
  /** 1 for the first usable version of the link, one more for each after it. */
  number: number;
  /**
   * The draft id by place; `''` is the folder itself (a folder of one style); a look names its
   * places as the folder does (`styles/combo`, `cards/results`, `thumbnail`).
   */
  styles: Record<string, string>;
  /** A look: the SHA-256 of its `layout.json` as written; absent for a folder of one style. */
  layout?: string;
}

/**
 * The version of a look that the page said it applied last, with the text of its `layout.json`
 * (kept when the version is not listed any more, and across runs of the program). After a
 * restart `number` is the number the version had in the run that applied it.
 */
export interface StyleFolderApplied {
  number: number;
  /** The SHA-256 of `layout`. */
  sha256: string;
  layout: string;
  /** The draft id of each place that version was made of (the version may not be listed any more). */
  styles: Record<string, string>;
  /**
   * The places the link has given the project a track for (the rule is at `LookFollowInput.given`
   * in the core's edit module).
   */
  given: string[];
}

/** What a look folder is made from. */
export type LookSource =
  /** A built-in layout preset (`arc` or `builtin:arc`). */
  | { kind: 'builtin'; id: string }
  /** One of the person's own layout presets. */
  | { kind: 'saved'; id: string }
  /** A layout preset the page made (what the open project looks like now). */
  | { kind: 'preset'; preset: LayoutPreset };

/** What the page knows of a watched folder. */
export interface StyleFolderState {
  /** The link: 32 hex digits, made when the folder was linked. */
  link: string;
  /** The folder's name (its last part; never a path). */
  name: string;
  /** Whether the folder holds one style or a whole look (`layout.json`). */
  kind: 'style' | 'look';
  /** The type of the style a folder of one style holds; null for a look. */
  type: StyledType | null;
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
  /** A look: the text of the `layout.json` of the version shown; null for a folder of one style. */
  shownLayout: string | null;
  /** A look: what the page said it applied last (see `styleFolders.applied`); null when it never did. */
  applied: StyleFolderApplied | null;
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

/** What `styleFolders.createLook` answers. */
export type StyleFolderLookAnswer =
  | { status: 'cancelled' }
  /** `unheld`: what of the layout preset the folder cannot hold (the same lines the preview gave). */
  | { status: 'linked'; state: StyleFolderState; unheld: string[] };

/** What `styleFolders.saveLayout` answers. */
export type StyleFolderSaveAnswer =
  /** `layout.json` was written and is the newest version; `unheld` is what it could not hold of the layout preset. */
  | { status: 'saved'; state: StyleFolderState; unheld: string[] }
  /** The folder has changes that are in no version (see `styleFolders.useVersion`). */
  | { status: 'unsaved' }
  /** The link was paused or stopped before anything was written. */
  | { status: 'notWritten' };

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
   * `type`, or a whole look (`layout.json`, with every style it uses) when `type` is `'look'`. A
   * folder of the other kind is refused (`refused`, saying which kind to open). A folder is never
   * linked twice to the same project.
   */
  'styleFolders.open': {
    request: { type: StyledType | 'look' };
    response: StyleFolderOpenAnswer;
  };
  /**
   * What a new folder of a whole look would not hold of `from`, one sentence each (a part of a
   * layout preset the folder has no place for, a style that is not installed). Nothing is asked
   * or written.
   */
  'styleFolders.previewLook': { request: { from: LookSource }; response: { unheld: string[] } };
  /**
   * Asks where to make a new folder of a whole look (a save dialog), writes the look `from` there
   * (each style of it in its own folder; the same names as `--style-new`) and links it.
   * `cancelled` when the dialog is. BAD_REQUEST when the place is not free or `from` is not there.
   */
  'styleFolders.createLook': { request: { from: LookSource }; response: StyleFolderLookAnswer };
  /**
   * Says that the page applied the version `number` of a look to the project: from then on the
   * link's `applied` is that version, kept (with the text of its `layout.json`) beside the drafts
   * so that the same folder opened again in the same project names it again. `given` are the
   * places the page has put a track for in the project (the places already given stay given). The
   * drafts of that version join the link's `families`, also in a later run. With `sha256` (of its
   * `layout.json`) it can be a version applied before that is no longer listed. BAD_REQUEST for
   * a version that is neither, or a link of one style.
   */
  'styleFolders.applied': {
    request: { link: string; number: number; given: string[]; sha256?: string };
    response: StyleFolderState;
  };
  /**
   * Writes the `layout.json` of the look `preset` makes (the studio's changes) into the folder,
   * and nothing else: with the guarantees of `styleFolders.useVersion` (a folder with changes
   * that are in no version is not written over unless `replace`). The styles of the preset that
   * are drafts of the link are the folder's own; one that is neither built in nor a draft of the
   * link is left as the layout holds it and told in `unheld`. The new version keeps the places of
   * the newest one.
   */
  'styleFolders.saveLayout': {
    request: { link: string; preset: LayoutPreset; replace: boolean };
    response: StyleFolderSaveAnswer;
  };
  /**
   * Keeps the look of the version shown in the person's own layout presets (its styles are the
   * drafts); answers the layout preset made.
   */
  'styleFolders.saveToMine': { request: { link: string }; response: StoredLayoutPreset };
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
  /**
   * Asks where to save the shown version as a file and writes it: a `.ordstyle` for a folder of
   * one style, a `.ordlayout` (its styles the drafts) for a look; its name, or null when cancelled.
   */
  'styleFolders.saveAs': { request: { link: string }; response: string | null };
  /**
   * Makes the shown version into a file for the install dialog: a token that names it. For a
   * folder of one style a `.ordstyle` for `stylePacks.previewInstall` and `stylePacks.install`;
   * for a look a `.ordlayout` for `layoutPresets.previewImport` and `layoutPresets.import`, whose
   * styles are named as the person wrote them (not as drafts). The file is removed when the link
   * ends.
   */
  'styleFolders.offer': { request: { link: string }; response: string };
  /**
   * The drafts the page does not have yet (its ids are `except`), as installed packs are listed.
   * With `want` only the drafts of those ids are answered: the page asks for what it needs, not
   * for every draft there is.
   */
  'styleFolders.drafts': {
    request: { except: string[]; want?: string[] };
    response: InstalledStylePack[];
  };
}

export const STYLE_FOLDER_IPC_CHANNELS = [
  'styleFolders.create',
  'styleFolders.open',
  'styleFolders.previewLook',
  'styleFolders.createLook',
  'styleFolders.applied',
  'styleFolders.saveLayout',
  'styleFolders.saveToMine',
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
