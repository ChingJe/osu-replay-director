/**
 * The studio's projects over IPC: the `projects.*` channels and events of `IpcContract` (see
 * `api.ts`).
 *
 * The main process keeps the projects in the library folder, one file each in `projects`. A
 * project is named by its own id (a random string, see `newProjectId`); the play it was made
 * for (a replay by the hash of its file, or the difficulty Auto plays by its MD5) is a fact the
 * project keeps (`plays` of {@link ProjectMeta}), so a play can have any number of versions. The
 * page defines what a project holds; the main process stores it as plain JSON (with the few facts
 * it needs to list the project) and reads which files of the asset folder it names, so that
 * removing unused files keeps them.
 *
 * Words: a project is all the versions of one play; a version is one stored file (the code's type
 * for it is `Project*`, so a `ProjectMeta` describes a version). The intro, outro, results and
 * fail clips are scenes here and in the IPC; the edit planner calls the same clips cards.
 */

import type { EmptyRequest } from './api.ts';
import type { LibraryKind, ReplayInfo } from './api-library.ts';
import type { PictureAnswer } from './api-osu.ts';
import type { PickedFolder } from './api-operations.ts';
import type { AssetType } from './asset-refs.ts';
import type { ProjectPlay } from './library/project-play.ts';

export type { ProjectPlay };

/** What every project file's `format` says. */
export const PROJECT_FORMAT = 'osu-replay-director/project';

/** The largest project accepted, as JSON text, bytes. */
export const MAX_PROJECT_BYTES = 32 * 1024 * 1024;

/** Longest title and subtitle a project keeps, characters. */
export const MAX_PROJECT_TEXT = 200;

/** What the project list shows of a project, kept with it by the page. */
export interface ProjectMeta {
  /** The version's name; the versions of one play have different names (see `projectNameProblem`). */
  name: string;
  /**
   * The plays the project was made for: the first, by which projects are grouped, then those its
   * time line names (`playsOfProject`).
   */
  plays: ProjectPlay[];
  /** Who played each of `plays`; only where there is more than one. */
  players?: string[];
  /** The play's title (`Artist - Title [Difficulty]`). */
  title: string;
  /** Whose play: `Replay by <player>`, or `Auto`. */
  subtitle: string;
  /** The beatmap's MD5 (lower-case hex), used to find the beatmap on another computer; null if unknown. */
  beatmapMd5: string | null;
  /** The video's length, ms. */
  durationMs: number;
  /** How many files the project lists as its media. */
  mediaCount: number;
  /** When the version was made, ms since 1970-01-01 UTC. */
  createdAt: number;
}

/** One project of the library, as listed. */
export interface ProjectSummary {
  /** The project's id; it names the file. */
  id: string;
  /** What the project says of itself; null for a file whose header cannot be read. */
  meta: ProjectMeta | null;
  /** When it was last saved, ms since 1970-01-01 UTC. */
  modifiedAt: number;
  /** The file's size, bytes. */
  bytes: number;
  /** The file cannot be read as a project: it is damaged, or a newer version made it (`newer`). */
  damaged: boolean;
  /** Only for a vertical (9:16) project, as in its time line. */
  shape?: 'vertical';
  /** A newer version of the application made it: the plays it names, none when that is unknown. */
  newer?: { plays: ProjectPlay[] };
}

/** A project as `projects.get` answers. */
export type StoredProject =
  | { status: 'missing' }
  /** The file could not be read; it was set aside, and the project starts afresh. */
  | { status: 'damaged' }
  /** A newer version of the application made the file; it stays as it is. */
  | { status: 'newer' }
  | {
      status: 'ok';
      project: unknown;
      meta: ProjectMeta;
      modifiedAt: number;
      /**
       * The format version of `project` as the file holds it: 1 for what 0.1.0 to 0.2.2 wrote,
       * which the page upgrades (`upgradeStoredProject`) and writes back as version 2; 3 for a
       * project with more than one play.
       */
      version: 1 | 2 | 3;
    };

export interface ProjectChannels {
  /** The library's projects, the most recently saved first. */
  'projects.list': { request: EmptyRequest; response: ProjectSummary[] };
  /**
   * The project `id`. A file that cannot be read is set aside (kept as `.damaged`) and
   * answered as damaged, so that it affects no other project; with `peek` (the render window,
   * which changes nothing) it is only answered as damaged and left where it is. A file a newer
   * version made is always left where it is.
   */
  'projects.get': { request: { id: string; peek?: boolean }; response: StoredProject };
  /**
   * Sets the file of the project `id` aside (as `.damaged`, never over an earlier one) because
   * the page found it unusable, so that the project starts afresh without overwriting it. The
   * name it was kept as, or null when there was no file.
   */
  'projects.setAside': { request: { id: string }; response: { fileName: string | null } };
  /**
   * Writes the project `id` (plain JSON of at most {@link MAX_PROJECT_BYTES}) with `meta` and
   * `project`, at once and whole. With `create`, CONFLICT when the id is taken (by more than a file
   * that a save told as failed made), or when another version of the same play has the name;
   * without it, NOT_FOUND when the version was deleted meanwhile.
   * CHANGED_ELSEWHERE when the file was written elsewhere since this run last read or wrote it.
   * With `keepTime` the file keeps the time it was saved last (no edit of the user's: it must not
   * become the version the play opens with); it has no effect with `create`.
   */
  'projects.save': {
    request: {
      id: string;
      meta: ProjectMeta;
      project: unknown;
      create: boolean;
      keepTime?: boolean;
    };
    response: null;
  };
  /**
   * Gives the project `id` the name `name` (the spaces around it are cut) and changes nothing
   * else of it. Resolves to the project as listed. NOT_FOUND when it is not there, CONFLICT when
   * another version of its play has the name, BAD_REQUEST for a name that is not a version's
   * (empty, over 80 characters, with a control character).
   */
  'projects.rename': { request: { id: string; name: string }; response: ProjectSummary };
  /**
   * Copies the project `id` as the new project `copyId` called `name`: a new creation time, the
   * same project. Resolves to the copy as listed. The errors of `projects.rename`, and CONFLICT
   * when `copyId` is taken, unless by a copy under it that was told as failed, which is made again.
   */
  'projects.duplicate': {
    request: { id: string; name: string; copyId: string };
    response: ProjectSummary;
  };
  /**
   * Copies the website picture at each of `urls` (at most `MAX_PICTURES_PER_REQUEST`) into the
   * library, for the projects that keep them; answered as `osuApi.pictures`. WRITE_FAILED (or
   * NO_SPACE) when one cannot be written.
   */
  'projects.keepPictures': { request: { urls: string[] }; response: PictureAnswer[] };
  /** Moves the project file `id` (of `projects.list`) to the system's trash. */
  'projects.delete': { request: { id: string }; response: null };
  /**
   * What the project `id` can take along in a `.ordproject` file, for the export dialog: its asset
   * files (each with where it is used), its replays and the beatmap set, with their sizes.
   */
  'projects.exportPlan': { request: { id: string }; response: ProjectExportPlan };
  /**
   * Shows the save dialog and writes the project `id` as a `.ordproject` file with what `pack`
   * says: the asset files and replays whose hashes it lists, the whole beatmap set (read from the
   * library or the osu! folders, never written) and the website data it keeps. What is not packed
   * is only named: an asset file shows as missing where the project is opened, a replay is looked
   * for by its hash and the beatmap by its MD5. BAD_REQUEST for a file that cannot be packed
   * (over the limit of one file, or past the total) or that the project does not use. Resolves to
   * what was written, or null when the dialog was cancelled. NOT_FOUND when the project is not
   * there; BAD_REQUEST for an unreadable project file, or a beatmap set too large for the file.
   */
  'projects.exportFile': {
    request: { id: string; pack: ProjectPack };
    response: ProjectExportResult | null;
  };
  /**
   * Shows the folder dialog for the files of several projects; the folder chosen (its token is for
   * `projects.exportInto`), or null when cancelled. WRITE_FAILED for a folder of an osu! installation.
   */
  'projects.pickExportFolder': { request: EmptyRequest; response: PickedFolder | null };
  /**
   * Writes the project `id` as `projects.exportFile` does, without a dialog, into the folder
   * `folder` names, under the project's name; ` (2)`, ` (3)`… is added when a file has it, and no
   * file is ever replaced. NOT_FOUND also for a token the main process no longer knows.
   */
  'projects.exportInto': {
    request: { id: string; pack: ProjectPack; folder: string };
    response: ProjectExportResult;
  };
  /**
   * Shows the open dialog for one `.ordproject` file; a token that names the file chosen, or null
   * when cancelled.
   */
  'projects.pickFile': { request: EmptyRequest; response: string | null };
  /**
   * A token for a file dropped on the page, by the path the preload read from it (only
   * `OrdBridge.dropProjectFile` calls it): an absolute path on this computer.
   */
  'projects.dropFile': { request: { path: string }; response: string };
  /**
   * Reads and checks the `.ordproject` file `token` names and writes nothing. INVALID_ARCHIVE
   * (with what is wrong) for anything that is not a valid project file; NOT_FOUND for a token
   * the main process no longer knows.
   */
  'projects.previewImport': { request: { token: string }; response: ProjectImportPreview };
  /**
   * Reads and checks the file again, then adds what it holds: its asset files to the asset
   * folder, its replays and beatmap set to the library (through the checks of an import), and
   * the project, always as a new version (with a new id, and the next free name when the play
   * already has a version of that name). BAD_REQUEST, writing nothing, when the file is no
   * longer the one previewed (`sha256` is the preview's).
   */
  'projects.import': {
    request: { token: string; sha256: string };
    response: ProjectImportResult;
  };
}

/** What the user chose to pack in an exported project. */
export interface ProjectPack {
  /** The SHA-256 of each asset file to pack (the others are only named). */
  assets: string[];
  /** The hash of each replay to pack, as the project's plays name them. */
  replays: string[];
  beatmapSet: boolean;
  /** The website data the project keeps, with its pictures. */
  website: boolean;
}

/** One replay of a project, as the export and the import tell of it. */
export interface ProjectReplayNamed {
  /** As the project's play names it. */
  hash: string;
  /** Who played it, as the project keeps it (`ProjectMeta.players`); empty for a project of one. */
  player: string;
  /** What tells two replays of one player apart; null where the replay is not at hand. */
  replay: Pick<
    ReplayInfo,
    'playerName' | 'mods' | 'client' | 'counts' | 'accuracy' | 'timestamp'
  > | null;
}

/** A file the project could take along. */
export interface ProjectExportPlan {
  assets: {
    sha256: string;
    type: AssetType;
    /** The name the asset folder shows for it. */
    name: string;
    bytes: number;
    /** Where the project uses it ("Element Banner", "Clip Long sound"), at most a few. */
    usedBy: string[];
  }[];
  /** The replays of the project, the first play's first; none for Auto. `bytes` is null where the file cannot be read. */
  replays: (ProjectReplayNamed & { bytes: number | null })[];
  /** The whole beatmap set; null when the library has none for the project. */
  beatmapSet: { bytes: number } | null;
  /** The website data the project keeps; null when it keeps none. */
  website: {
    /** When the oldest of it was had, ms since 1970; null when it holds no answer. */
    fetchedAt: number | null;
    /** Its size with its pictures, and that of the pictures alone. */
    bytes: number;
    pictureBytes: number;
    /** The sizes in pixels of its pictures, added up. */
    picturePixels: number;
  } | null;
}

/** What an export wrote. */
export interface ProjectExportResult {
  /** The file's name (without its folder). */
  fileName: string;
  /** The asset files packed, and those only named (too large to pack). */
  assets: { packed: number; named: number };
  /** How many replay files are in the file. */
  replays: number;
  /** The hashes of the replays chosen that could not be read, so they are not in it. */
  unread: string[];
  /** Whether the beatmap set is in the file. */
  beatmapSet: boolean;
  /** What else the user is told: a beatmap set or website data that could not be included. */
  notices: string[];
}

/** Where the beatmap of an imported project is. */
export type ProjectBeatmapState = 'in-library' | 'included' | 'missing';

/** What a `.ordproject` file holds, read and checked, for the user to decide on the import. */
export interface ProjectImportPreview {
  /** The file's name (without its folder). */
  fileName: string;
  /** The file's size, bytes. */
  bytes: number;
  /** The SHA-256 of the whole file, hex: the import checks the file is still this one. */
  sha256: string;
  meta: ProjectMeta;
  /** How many versions of the same play the library has (only shown). */
  versions: number;
  /** The asset files it lists: how many, how many are in the file, how many are only named. */
  assets: { total: number; packed: number; named: number };
  /**
   * The replays of the project, the first play's first; none for Auto. Each is in the file
   * (`included`), only in the library, or in neither. A project of two says `in-library` also of
   * one the file has too.
   */
  replays: (ProjectReplayNamed & { state: 'included' | 'in-library' | 'missing' })[];
  /** The beatmap: in the library or the osu! folders (by MD5), in the file, or neither. */
  beatmap: ProjectBeatmapState;
}

/** What an import wrote. */
export interface ProjectImportResult {
  /** The id of the new version. */
  id: string;
  /** The name it was given: the file's, or the next free one when the play has a version of that name. */
  name: string;
  beatmap: ProjectBeatmapState;
  /** The asset files that were added to the asset folder, and those left missing. */
  assets: { added: number; missing: number };
  /** The kinds of library lists the import changed (the replay, the beatmap set). */
  changed: LibraryKind[];
  /** The replays in the file that the library did not take, each by its play’s hash, and why. */
  refused: { hash: string; reason: string }[];
  /** What else the user is told: a beatmap set that could not be imported. */
  notices: string[];
}

/** The names of {@link ProjectChannels}; `IPC_CHANNELS` includes them. */
export const PROJECT_IPC_CHANNELS = [
  'projects.list',
  'projects.get',
  'projects.setAside',
  'projects.save',
  'projects.rename',
  'projects.duplicate',
  'projects.delete',
  'projects.keepPictures',
  'projects.exportPlan',
  'projects.exportFile',
  'projects.pickExportFolder',
  'projects.exportInto',
  'projects.pickFile',
  'projects.dropFile',
  'projects.previewImport',
  'projects.import',
] as const satisfies readonly (keyof ProjectChannels)[];

/** The `projects.*` events; part of `IpcEvents`. */
export interface ProjectEvents {
  /** A project was deleted or imported: lists of them are stale. */
  'projects.changed': Record<string, never>;
}
