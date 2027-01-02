/**
 * The library's data as the IPC channels carry it (`IpcContract` in `api.ts`): beatmap sets,
 * skins and replays as listed, their manifests, the library ids that name them, and the
 * `ord://` URLs the renderer reads their files through.
 */

import type { ReplayCounts } from './replay/types.ts';
import type { AppliedMod } from './mods.ts';
import type { IpcError } from './api.ts';
import type { RulesClient } from './types.ts';
import type { SkinIni } from './skin/skin-ini.ts';

// ---------------------------------------------------------------------------
// Library data
// ---------------------------------------------------------------------------

/**
 * A difficulty as the library lists it, for display, sorting and matching
 * replays. Imported sets and sets scanned from their files describe what the
 * `.osu` files say; sets of a local osu! stable installation take most of it
 * from stable's beatmap database (`osu!.db`), as noted per field.
 *
 * File names here may differ in case from the files on disk (stable's
 * database keeps the spelling it was given). Consumers find the files
 * through the set's manifest (`FileIndex`, case-insensitive) or a resolver
 * that checks the path; they never join these names onto a folder directly.
 */
export interface DifficultyInfo {
  /**
   * `.osu` file name inside the beatmap set folder. For a stable set, the
   * name in `osu!.db` (its case may differ from the file's).
   */
  filename: string;
  /** Difficulty name. */
  version: string;
  title: string;
  artist: string;
  /** The mapper. */
  creator: string;
  cs: number;
  ar: number;
  od: number;
  hp: number;
  /**
   * Milliseconds from time 0 to the start of the last hit object (or to the end
   * of the last object when it is a spinner). For a stable set, the total time
   * `osu!.db` gives, which stable computes in its own way.
   */
  lengthMs: number;
  objectCount: number;
  /**
   * Audio file path inside the set folder, as it actually exists there (the
   * name in the `.osu` is matched case-insensitively). Null when missing.
   * For a stable set, the name in `osu!.db` as the `.osu` gives it, not
   * checked against the folder: look it up case-insensitively.
   */
  audio: string | null;
  /**
   * `PreviewTime` of the `.osu`: where in the audio (ms) the song preview
   * starts. -1 when the beatmap does not set one.
   */
  previewTime: number;
  /**
   * Background image path inside the set folder, resolved like `audio`. Null
   * when none or missing. For a stable set described by `osu!.db` (which does
   * not name it), the name the `.osu` gives, read in the background after a
   * scan (null until then, see the `backgrounds` scan phase) and, like
   * `audio`, not checked against the folder: look it up case-insensitively.
   */
  background: string | null;
  /**
   * MD5 of the `.osu` file's bytes, lower-case hex: how replays and score
   * databases refer to a difficulty. For a stable set, the MD5 in `osu!.db`,
   * which is out of date if the file was edited outside stable.
   */
  md5: string;
  /**
   * Star rating with no mods, computed by the application with osu!'s own calculator (see
   * `pp.difficulty`), never the value osu! stored. Null until it is computed (it is computed in
   * the background after a scan or import, see the `library.ppProgress` event; the list then
   * changes) and when it cannot be (the `.osu` file is missing or unreadable).
   */
  starRating: number | null;
  /**
   * The main BPM with no mods: the tempo whose beat length lasts longest up to the end of the
   * last hit object (osu!lazer's `GetMostCommonBeatLength`, which counts the first red line from
   * time 0), rounded to 2 decimals. For
   * filtering and sorting; the detail panel shows the range from the parsed `.osu`. Null when
   * unknown (no uninherited timing point).
   */
  bpm: number | null;
}

export interface BeatmapSetInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}). */
  id: string;
  title: string;
  artist: string;
  creator: string;
  /** osu!standard difficulties only. */
  difficulties: DifficultyInfo[];
  /**
   * Library ids of the same set in other sources, listed once under `id`:
   * sets whose osu!standard difficulties have exactly the same MD5s. The
   * listed id is the first source in the order imported, stable, lazer.
   * Absent when the set is in one source only.
   */
  alsoIn?: string[];
  /**
   * When the set was added, in milliseconds since 1970-01-01 UTC: osu!lazer's `DateAdded`; for
   * stable, the modification time of the set's folder in Songs (stable records no date added,
   * and the folder's time also changes when the set is edited); for an imported set, when it
   * was imported. For a set listed in several sources (`alsoIn`), the earliest of their dates.
   * Null when unknown.
   */
  dateAdded: number | null;
}

export interface SkinInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}); `builtin:<name>` for built-in skins. */
  id: string;
  name: string;
  author: string;
  /** True for the skins that ship with the application. */
  builtin: boolean;
  /**
   * True for the skins of a local osu! installation, which the application
   * only reads and never changes or deletes. Absent for the others.
   */
  readOnly?: boolean;
  /** Never set: skins are not merged across sources (equal names do not mean equal files). */
  alsoIn?: string[];
}

/** Why a skin cannot be read now, though nothing says it is gone. */
type SkinAwayReason =
  /** The local osu! installation it belongs to is set to off. */
  | 'off'
  /** That installation was not read to its end yet in this run. */
  | 'reading'
  /** Its folder, or the list it would be in, cannot be read. */
  | 'unreadable';

/**
 * Where a skin that something names stands. `gone` needs proof: every folder it was ever listed in
 * was read fully without it since. Whatever is not clear is `away`. The names are those of the
 * last time the skin was listed; null when it is not known.
 */
export type SkinPresence =
  | { state: 'here'; name: string }
  | { state: 'away'; name: string | null; reason: SkinAwayReason }
  /**
   * It is in `folder` (null when that is not known), and its source is read now from another
   * folder, which does not hold it.
   */
  | { state: 'away'; name: string | null; reason: 'elsewhere'; folder: string | null }
  | { state: 'gone'; name: string | null };

/** A skin that was listed once and is not listed now (see {@link SkinPresence}). */
export interface UnlistedSkin {
  /** Library id. */
  id: string;
  name: string;
  state: 'away' | 'gone';
}

/**
 * Maps each file's folded (Unicode NFC, then lower-cased), `/`-separated
 * relative path to its actual relative path on disk. Clients look names up here (case-insensitively)
 * instead of probing with requests, and fetch files by the actual path.
 */
export type FileIndex = Record<string, string>;

export interface BeatmapSetManifest {
  /** Library id. */
  id: string;
  files: FileIndex;
  /**
   * The offset the osu! website set for the set, whole milliseconds: with a positive one the song
   * is heard that much earlier against the objects. Absent: none, or none that a local osu! knows.
   */
  songOffsetMs?: number;
}

export interface SkinManifest {
  /** Library id. */
  id: string;
  files: FileIndex;
  ini: SkinIni;
}

/**
 * A `.osr` replay of the library (imported, or in a local osu!
 * installation): what its header says, enough to list it and match it to a
 * difficulty without reading the file again.
 */
export interface ReplayInfo {
  /**
   * Library id, `<source>:<id>` (see {@link LibraryRef}). The id after the
   * source is the start of the SHA-256 of the file in every source, so the
   * same replay has the same id everywhere.
   */
  id: string;
  /**
   * Library ids of the same replay (the same file contents) in other
   * sources, listed once under `id` (the first source in the order imported,
   * stable, lazer). Absent when the replay is in one source only.
   */
  alsoIn?: string[];
  /**
   * Name of the file the replay was imported from (no folders), for display;
   * the stored file's name (`<id>.osr`) if the library lost its index.
   */
  fileName: string;
  /** MD5 of the beatmap's `.osu` file, lower-case hex; compare with `DifficultyInfo.md5`. */
  beatmapMd5: string | null;
  playerName: string | null;
  /** Which client recorded it. */
  client: RulesClient;
  /** The game version: stable's build date (`YYYYMMDD`), or 30000000 and above for lazer. */
  version: number;
  /** The mods of the play; a stable replay's include `CL` (Classic), as lazer marks them. */
  mods: AppliedMod[];
  /** When the play was set, in milliseconds since 1970-01-01 UTC. */
  timestamp: number;
  counts: ReplayCounts;
  /** Total score as the client shows it. */
  score: number;
  maxCombo: number;
  /** The play has no miss and no slider break (the header's "perfect" flag). */
  perfect: boolean;
  /**
   * The grade osu!lazer gave the play, from the score data a lazer replay file carries; `F`
   * for a failed play. Absent for stable replays (the renderer computes their grade from
   * `counts` and the mods, by stable's rules) and for lazer files without it.
   */
  rank?: ReplayGrade;
  /**
   * A lazer play that failed and went on to the end, as multiplayer plays do (`rank` is `F`,
   * yet the file judges every object). Absent otherwise.
   */
  continuedAfterFail?: true;
  /**
   * Accuracy (0–1) by osu!lazer's formula, from the full judgement statistics a lazer replay
   * file carries (slider ticks and ends count). Absent for stable replays and lazer files
   * without the statistics; the renderer then computes it from `counts`.
   */
  accuracy?: number;
  /**
   * Star rating of the beatmap under the replay's mods, computed like
   * `DifficultyInfo.starRating`. Null until computed and when the beatmap is not in the
   * library. Absent only on a replay not yet listed: listing always fills it in (it is not stored
   * with the replay).
   */
  starRating?: number | null;
  /**
   * pp of the play by osu!'s current formula, from what the file says: for a stable replay the
   * header's counts and total score (mapped as `ScoreStatistics` describes), for a lazer replay
   * the statistics in its file. Null like `starRating`, and for a play that ended early (`rank`
   * is `F`, or the header judges fewer objects than the beatmap has): osu! gives failed plays no
   * pp. Not what the play was given when it was set (the formula changes over time), and it can
   * differ from the player's `pp.play`, which counts with our judging engine.
   */
  pp?: number | null;
  /**
   * The osu! website's score id the replay was downloaded for (`osuApi.downloadReplay`, a
   * pasted score link): the library marks it as downloaded. Absent for every other replay.
   */
  apiScoreId?: number;
}

/** osu!lazer's grades (`ScoreRank`): XH and SH are the silver SS and S (with HD or FL); F is a failed play. */
export type ReplayGrade = 'XH' | 'X' | 'SH' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export type ImportKind = 'beatmapset' | 'skin' | 'replay';

// ---------------------------------------------------------------------------
// Library ids and ord:// URLs
// ---------------------------------------------------------------------------

/**
 * Where a library item comes from: imported into the app's own library,
 * shipped with the app, or read (never written) from a local osu! stable or
 * osu!lazer installation.
 */
export const LIBRARY_SOURCES = ['imported', 'builtin', 'stable', 'lazer'] as const;
export type LibrarySource = (typeof LIBRARY_SOURCES)[number];

/** The kinds of library items stored as folders: beatmap sets and skins. */
export type LibraryFolderKind = 'songs' | 'skins';

/** The kinds of library items: beatmap sets, skins and replays. */
export type LibraryKind = LibraryFolderKind | 'replays';

/**
 * A library item: its source and its id within that source (for imported and
 * built-in items, the name of its folder). Written as a single string, the
 * library id, in the form `<source>:<id>` (see `formatLibraryId`); that
 * string is what `BeatmapSetInfo.id` and `SkinInfo.id` hold.
 */
export interface LibraryRef {
  source: LibrarySource;
  id: string;
}

/** A library item together with the kind of folder it lives in; what an `ord://` URL names. */
export interface LibraryItemRef extends LibraryRef {
  kind: LibraryFolderKind;
}

/**
 * What an import did to the library: added a new item, replaced one with different
 * contents, or found the same contents already there.
 */
export type ImportChange = 'added' | 'updated' | 'unchanged';

/**
 * Outcome of importing one file named in `library.import`; `path` is the file's path (empty for
 * a token the main process did not know) and `id` the new item's library id.
 */
export type ImportResult =
  | { path: string; ok: true; type: ImportKind; id: string; change: ImportChange }
  | { path: string; ok: false; error: IpcError };

/**
 * A beatmap set in files to import whose beatmaps name a video the archive holds (see
 * `library.listImportVideos`): the token of its `.osz`, what to call it, and the size the
 * videos take once extracted.
 */
export interface ImportVideoOffer {
  token: string;
  /** "Artist - Title" of the set, or the file's name when its beatmaps say none. */
  name: string;
  bytes: number;
}

/**
 * What `library.dropFiles` answers for one dropped path: a token for `library.import`, or why
 * the path is refused, with the name of the file (without its folder) to tell the user.
 */
export type DroppedFile =
  { ok: true; token: string } | { ok: false; name: string; error: IpcError };
