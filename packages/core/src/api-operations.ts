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
  /** The library's files now; other things in its folder do not count. */
  files: number;
  /** Their total size, bytes. */
  bytes: number;
  /**
   * Null when nothing is wrong. Lasts until `library.openChosen` finds it gone, or another library
   * is chosen (`library.move`, `library.use`, `library.resetLocation`).
   */
  problem: LibraryProblem | null;
}

/** Files that a move of the library left where the user may not look for them. */
export type LeftBehind = LeftFiles &
  (
    | {
        /**
         * `old`: things of the user, or changed meanwhile, in the old folder. `copies`: what a move
         * that failed made in the new folder and may not remove.
         */
        what: 'old' | 'copies';
      }
    | {
        /**
         * When the user gave the new folder up: the old one, whole (`library`) or with some of its
         * files or none (`part`).
         */
        what: 'library' | 'part';
        /** The new folder, absolute: the whole library, and what was added since; may be away. */
        complete: string;
      }
  );

export interface LeftFiles {
  /** Where it is now, absolute. */
  folder: string;
  /** The first few of them, relative to `folder`. */
  names: string[];
  count: number;
}

export type OfferedLeftBehind = LeftBehind & {
  /** Names `folder` for `library.openLeft`. */
  token: string;
};

/** A linked folder of the library whose drive the start waits for. */
export interface LinkWait {
  name: string;
  /** Where the link leads. */
  place: string;
}

export type LibraryProblem =
  | { kind: 'missing'; folder: string }
  /** `file` is the copy of the settings that is kept. */
  | { kind: 'damaged'; file: string }
  | { kind: 'unreadable'; file: string }
  /** A newer version of the application wrote `file`, which is left as it is. */
  | { kind: 'newer'; file: string }
  /** `songs`, here and below: the osu! Songs folder found before that this is about, if it is one. */
  | { kind: 'osuData'; folder: string; songs?: string | undefined }
  /** `folder` is a link to a place that did not answer in time. */
  | { kind: 'noAnswer'; folder: string }
  /** `folder` is a link out of the library, which the user did not confirm. */
  | { kind: 'unconfirmed'; folder: string }
  | { kind: 'insideOsu'; folder: string; songs?: string | undefined }
  /** What would write into `folder` fails with WRITE_FAILED. */
  | { kind: 'writesOsu'; folder: string; songs?: string | undefined }
  /**
   * `folder` of the open library is a link to `place`, which is not there now. `away` is every such
   * folder, `folder` included.
   */
  | { kind: 'folderAway'; folder: string; place: string; away: readonly string[] };

/**
 * Why a folder cannot become the library folder. The checks run in this order and the first
 * that fails is reported. `library.checkMove` checks the folder it would use: the one chosen,
 * or a new `osu-replay-director` folder inside it when it already holds other things (and is
 * not the library folder, nor a file).
 */
export type MoveProblem =
  /** The location is fixed (`LibraryLocation.fixed`). */
  | 'fixed'
  | 'linkedFolder'
  | 'holdsOsu'
  /**
   * A Songs folder of osu! that was found before cannot be reached, and may lead into the folders
   * that would move.
   */
  | 'songsNoAnswer'
  /** The target is the current library folder. */
  | 'same'
  /** The target is inside the current library folder. */
  | 'insideLibrary'
  /** The target contains the current library folder. */
  | 'containsLibrary'
  /** The target overlaps (is inside, or contains) a local osu! installation's folder. */
  | 'overlapsOsu'
  /** The target is inside a Songs folder of osu! that was found before. */
  | 'knownSongs'
  /** The file that named the osu! folders was damaged: they have to be chosen again first. */
  | 'chooseOsu'
  /** The target overlaps the application's cache folder. */
  | 'overlapsCache'
  /** The target exists and is a file, not a folder. */
  | 'notFolder'
  /**
   * The target is a folder with something in it (only empty or new folders are accepted): for
   * `library.checkMove`, the `osu-replay-director` folder inside a chosen folder that holds things.
   * The default folder may hold other things for `library.resetLocation`, but none with a name the
   * application uses.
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
  /** Absolute; null for every problem but `linkedFolder`, `holdsOsu`, `songsNoAnswer` and `knownSongs`. */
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
  /** The folder is inside a Songs folder of osu! that was found before. */
  | 'knownSongs'
  | 'chooseOsu'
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
  /** For `knownSongs`: that folder. */
  place?: string;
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
