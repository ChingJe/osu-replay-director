/**
 * Changing the library over IPC: deleting imported items, showing them in the system's file
 * manager, and moving the library folder. The payloads of the channels of `IpcContract` (see
 * `api.ts`) that act on files rather than list them.
 *
 * Items of a local osu! installation are never changed: the application only reads them.
 */

import type { IpcError } from './api.ts';
import type { LibraryKind } from './api-library.ts';

/** One library item: its kind and its library id (`<source>:<id>`, see `LibraryRef`). */
export interface LibraryItemKey {
  kind: LibraryKind;
  id: string;
}

/**
 * Outcome of deleting one item given to `library.delete`. Error codes: `READ_ONLY` for an item
 * that is not imported (a local osu! installation's, or a built-in skin), `NOT_FOUND`, `IN_USE`
 * (a file is locked, for example the replay being played on Windows), `LIBRARY_MOVING`.
 */
export type DeleteResult =
  | { kind: LibraryKind; id: string; ok: true }
  | { kind: LibraryKind; id: string; ok: false; error: IpcError };

/**
 * Where the library (the imported beatmap sets, skins and replays, and their index) is stored.
 * The application's cache folder (copies and indexes of the local osu! installations, computed
 * star ratings) is a separate folder and is not part of it.
 */
export interface LibraryLocation {
  /** The library folder, absolute; the same as `AppInfo.dataDir`. */
  path: string;
  /** The folder used when the user has not chosen one. */
  defaultPath: string;
  /** `path` is `defaultPath`. */
  isDefault: boolean;
  /**
   * The folder is fixed by the `ORD_DATA_DIR` environment variable (tests and portable setups):
   * it cannot be moved, and `library.move` and `library.resetLocation` fail with BAD_REQUEST.
   */
  fixed: boolean;
  /** Files in the library folder now (every file in it). */
  files: number;
  /** Their total size, bytes. */
  bytes: number;
  /**
   * What is wrong with where the library is: why the default one is open instead of the one the
   * user chose, or how the one open lies to osu!; null when nothing is. It lasts until
   * `library.openChosen` finds it gone, or another choice replaces it (`library.move`,
   * `library.use`, `library.resetLocation`).
   */
  problem: LibraryProblem | null;
}

/**
 * Why it cannot be told where osu! keeps its files: the settings of the osu! folders are `damaged`,
 * or cannot be read (`unreadable`); osu! stable has its `songs` in another folder that is not named;
 * or a place where osu! may be, or the one a link leads to, gave `noAnswer`.
 */
export type OsuDoubt = 'damaged' | 'unreadable' | 'songs' | 'noAnswer';

/** See {@link LibraryLocation.problem}. */
export type LibraryProblem =
  /**
   * `folder`, the one chosen or a folder of it that is a link, was not there when the application
   * started (its drive, say).
   */
  | { kind: 'missing'; folder: string }
  /** The settings file that names it is damaged; `file` is the copy of it that is kept. */
  | { kind: 'damaged'; file: string }
  /** The settings file that names it, `file`, cannot be read. */
  | { kind: 'unreadable'; file: string }
  /** The one chosen would write among osu!'s own files: `folder` is, or leads to, one of osu!'s. */
  | { kind: 'osuData'; folder: string }
  /**
   * The one chosen has a folder, `folder`, that is a link out of it, and whether that leads into
   * osu! cannot be told. `open`: this was found while it is open, and what would write there fails
   * with WRITE_FAILED.
   */
  | { kind: 'unknownOsu'; folder: string; why: OsuDoubt; open: boolean }
  /** The library that is open, `folder`, lies within an osu! folder. */
  | { kind: 'insideOsu'; folder: string }
  /** The library is open, and `folder`, one of its folders, is a link into an osu! folder. */
  | { kind: 'linkedOsu'; folder: string }
  /**
   * The library is open, and osu! was found where `folder`, the library's or one in it, is or
   * leads: what would write there fails with WRITE_FAILED.
   */
  | { kind: 'writesOsu'; folder: string };

/**
 * Why a folder cannot become the library folder. The checks run in this order and the first
 * that fails is reported. `library.checkMove` checks the folder it would use: the one chosen,
 * or a new `osu-replay-director` folder inside it when it already holds other things (and is
 * not the library folder, nor a file).
 */
export type MoveProblem =
  /** The location is fixed (`LibraryLocation.fixed`). */
  | 'fixed'
  /**
   * The library holds a link to a folder (`MoveCheck.place`): what it leads to would not be moved,
   * wherever the library goes.
   */
  | 'linkedFolder'
  /** The library folder holds an installation of osu! (`MoveCheck.place`), which is never moved. */
  | 'holdsOsu'
  /** The target is the current library folder. */
  | 'same'
  /** The target is inside the current library folder. */
  | 'insideLibrary'
  /** The target contains the current library folder. */
  | 'containsLibrary'
  /** The target overlaps (is inside, or contains) a local osu! installation's folder. */
  | 'overlapsOsu'
  /** The target overlaps the application's cache folder. */
  | 'overlapsCache'
  /** The target exists and is a file, not a folder. */
  | 'notFolder'
  /**
   * The target is a folder with something in it (only empty or new folders are accepted): for
   * `library.checkMove`, the `osu-replay-director` folder inside a chosen folder that holds things.
   */
  | 'notEmpty'
  /** The target (or the folder that would hold it) cannot be written. */
  | 'notWritable'
  /** The target's drive has too little free space for the library and a margin (5%, at least 100 MB). */
  | 'noSpace';

/** The answer of `library.checkMove`: whether the library can move to a folder. */
export interface MoveCheck {
  /**
   * The folder the library would move to (absolute, normalised): the one chosen, or the
   * `osu-replay-director` folder inside it (see {@link MoveProblem}).
   */
  target: string;
  /** Null when the move can start. */
  problem: MoveProblem | null;
  /** The link or folder a `linkedFolder` or `holdsOsu` problem is about, absolute; else null. */
  place: string | null;
  /** Files and bytes the move would copy (the library's current contents). */
  files: number;
  bytes: number;
  /** Free space on the target's drive, bytes; null when it cannot be told. */
  freeBytes: number | null;
}

/** The answer of `library.checkMove` over IPC: the check, and a token for `library.move`. */
export interface OfferedMoveCheck extends MoveCheck {
  /** Names `target` for `library.move`. */
  token: string;
}

/**
 * Why a folder cannot be used as the existing library folder (`library.checkUse`). The checks
 * run in this order and the first that fails is reported.
 */
export type UseProblem =
  /** The location is fixed (`LibraryLocation.fixed`). */
  | 'fixed'
  /** The folder is the current library folder. */
  | 'same'
  /** The folder does not exist or is not a folder. */
  | 'notFolder'
  /** The folder cannot be read. */
  | 'unreadable'
  /** The folder is not a library: it lacks the folders a library has (songs, skins, replays). */
  | 'notLibrary'
  /** The folder overlaps (is inside, or contains) a local osu! installation's folder. */
  | 'overlapsOsu'
  /** A folder of the library is a link, and whether that leads into osu! cannot be told now. */
  | 'unknownOsu'
  /** The folder overlaps the application's cache folder. */
  | 'overlapsCache'
  /** The folder is inside the current library folder, or contains it. */
  | 'overlapsLibrary';

/** The answer of `library.checkUse`: whether a folder can be used as the library, and what it holds. */
export interface UseCheck {
  /** The folder, absolute and normalised. */
  target: string;
  /** Null when the folder can be used. */
  problem: UseProblem | null;
  /** What the folder holds, when it is a library (zeros otherwise). */
  holds: { songs: number; skins: number; replays: number; projects: number; layoutPresets: number };
}

/** The answer of `library.checkUse` over IPC: the check, and a token for `library.use`. */
export interface OfferedUseCheck extends UseCheck {
  /** Names `target` for `library.use`. */
  token: string;
}

/** A folder chosen in `dialog.pickFolder`. */
export interface PickedFolder {
  /** Names the folder for the channels that use it. */
  token: string;
  /** The folder's path, to show the user. */
  path: string;
}

/**
 * Progress of `library.move` or `library.resetLocation`. The steps: copy every file to the
 * target, verify each copy, then remove the files from the old folder. `done`/`total` count
 * files and `bytes`/`totalBytes` their sizes, within the current phase. Sent at most every
 * 100 ms, and once when each phase ends.
 */
export interface MoveProgress {
  phase: 'copy' | 'verify' | 'remove';
  done: number;
  total: number;
  bytes: number;
  totalBytes: number;
}
