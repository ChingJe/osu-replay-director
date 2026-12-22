/**
 * The local osu! installations (stable and osu!lazer) the library reads and never writes: how
 * each is found, its state as the `sources.*` channels report it, and the steps of reading it.
 */

/** The local osu! installations the library reads (and never writes). */
export const LOCAL_SOURCES = ['stable', 'lazer'] as const;
export type LocalSource = (typeof LOCAL_SOURCES)[number];

/**
 * The folders `shell.openFolder` opens by name: the app's cache folder, or the folder of a
 * local osu! installation. The main process knows each path; the page never sends one.
 */
export const OPENABLE_FOLDERS = ['cache', 'logs', ...LOCAL_SOURCES] as const;
export type OpenableFolder = (typeof OPENABLE_FOLDERS)[number];

/** How an installation is found: detected, a folder the user picked, or not read at all. */
export type LocalSourceMode = 'auto' | 'manual' | 'off';

/** Why an installation's items are incomplete or out of date. */
export type LocalSourceProblem =
  /** A file was locked or being written; it is tried again on the next check. */
  | 'busy'
  /** The helper program that reads osu!lazer's database is missing or does not start (lazer only). */
  | 'helperMissing'
  /** osu!lazer's database is newer than this version of the application can read. */
  | 'schemaUnsupported'
  /** stable's `osu!.db` could not be parsed (reported only when no fallback was possible). */
  | 'formatUnsupported'
  /** stable's Songs folder is not where expected; the user should pick it. */
  | 'songsMissing'
  /**
   * The folder overlaps the application's cache folder (one is inside the
   * other), so it is not read; the user should pick another.
   */
  | 'overlapsCache'
  /** Another error; the log has the details. */
  | 'unreadable';

export interface LocalSourceStatus {
  source: LocalSource;
  mode: LocalSourceMode;
  /**
   * The folder read (a path on the user's own computer, shown to them); null
   * when none was found.
   */
  path: string | null;
  /** stable's Songs folder when the user picked one other than `<path>/Songs`. */
  songsPath?: string | null;
  state:
    /** No installation was found, or the folder the user picked is not one. */
    | 'notFound'
    | 'off'
    /** Being read; the items listed are those of the cache, if any. */
    | 'scanning'
    | 'ready'
    /** The last read failed (see `problem`); the items listed are those of the cache. */
    | 'stale'
    /** The last read failed and there is nothing to list. */
    | 'error';
  problem?: LocalSourceProblem;
  /** The file that held the setting was damaged, and it was not set since. */
  chooseAgain?: true;
  /** A newer version of the application wrote the settings of both: they cannot be changed here. */
  newerFile?: true;
  /** When the installation was last read successfully (ms since 1970-01-01 UTC); null if never. */
  scannedAt: number | null;
  counts: { beatmapSets: number; skins: number; replays: number };
}

/** The steps of reading an installation; `done` and `total` count each step's own units. */
export type ScanPhase =
  | 'detect'
  /** Reading stable's `osu!.db`. */
  | 'osuDb'
  /** Scanning stable's beatmap folders that `osu!.db` does not list (units: folders). */
  | 'songs'
  | 'skins'
  /** Reading replay headers (units: files). */
  | 'replays'
  /** Copying osu!lazer's database. */
  | 'lazerCopy'
  /** The helper reading the copy (units: as the helper reports them). */
  | 'lazerRead'
  /**
   * Reading the background image's names from the `.osu` files of stable's difficulties that
   * `osu!.db` describes (units: files; only those not read before). The sets are listed
   * already and get their backgrounds as they are read.
   */
  | 'backgrounds';
