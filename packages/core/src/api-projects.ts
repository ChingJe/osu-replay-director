/**
 * The studio's projects over IPC: the `projects.*` channels and events of `IpcContract` (see
 * `api.ts`).
 *
 * The main process keeps the projects in the library folder, one file each in `projects`. A
 * project is named by its own id (a random string, see {@link newProjectId}); the play it was made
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
import type { LibraryKind } from './api-library.ts';
import type { AssetType } from './asset-refs.ts';

/** What every project file's `format` says. */
export const PROJECT_FORMAT = 'osu-replay-director/project';

/** The largest project accepted, as JSON text, bytes. */
export const MAX_PROJECT_BYTES = 32 * 1024 * 1024;

/** Longest title and subtitle a project keeps, characters. */
export const MAX_PROJECT_TEXT = 200;

const ID_CHARACTERS = '[0-9a-z]{12}';

/** What a project id looks like: 12 characters of `0-9a-z`. */
export const PROJECT_ID = new RegExp(`^${ID_CHARACTERS}$`);

const PROJECT_FILE = new RegExp(`^(${ID_CHARACTERS})\\.json$`);

/** The id a project file's name holds (`<id>.json`); null for any other name. */
export function projectIdOfFile(name: string): string | null {
  return PROJECT_FILE.exec(name)?.[1] ?? null;
}

/** Whether `value` has the form of a project id. */
export function isProjectId(value: unknown): value is string {
  return typeof value === 'string' && PROJECT_ID.test(value);
}

/** `getRandomValues` exists wherever the core runs, but its type environment declares no platform globals. */
const { crypto: webCrypto } = globalThis as unknown as {
  crypto: { getRandomValues(bytes: Uint8Array): Uint8Array };
};

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
/** The largest multiple of the alphabet's size in a byte: bytes from it up are skipped, so that no character is likelier. */
const ID_BYTE_LIMIT = 252;

/** A new random project id (about 62 bits). The main process refuses an id that is already in use. */
export function newProjectId(): string {
  let id = '';
  while (id.length < 12) {
    for (const byte of webCrypto.getRandomValues(new Uint8Array(16))) {
      if (byte < ID_BYTE_LIMIT && id.length < 12) id += ID_ALPHABET[byte % ID_ALPHABET.length];
    }
  }
  return id;
}

/**
 * The play a project was made for: a replay (by the hash of its file, the same whatever source
 * lists the replay) or the difficulty Auto plays (by its MD5).
 */
export type ProjectPlay =
  | { readonly kind: 'replay'; readonly hash: string }
  | { readonly kind: 'auto'; readonly md5: string };

/** A string that is the same for the same play, to group and compare by: `replay:<hash>` or `auto:<md5>`. */
export function playKeyOf(play: ProjectPlay): string {
  return play.kind === 'replay' ? `replay:${play.hash}` : `auto:${play.md5}`;
}

/** What the project list shows of a project, kept with it by the page. */
export interface ProjectMeta {
  /** The version's name; the versions of one play have different names (see `projectNameProblem`). */
  name: string;
  /**
   * The plays the project was made for: exactly one for now (`checkProjectMeta`). Projects are
   * grouped by the first.
   */
  plays: ProjectPlay[];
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
  /** The file cannot be read as a project; it can only be deleted. */
  damaged: boolean;
}

/** A project as `projects.get` answers. */
export type StoredProject =
  | { status: 'missing' }
  /** The file could not be read; it was set aside, and the project starts afresh. */
  | { status: 'damaged' }
  | { status: 'ok'; project: unknown; meta: ProjectMeta; modifiedAt: number };

export interface ProjectChannels {
  /** The library's projects, the most recently saved first. */
  'projects.list': { request: EmptyRequest; response: ProjectSummary[] };
  /**
   * The project `id`. A file that cannot be read is set aside (kept as `.damaged`) and
   * answered as damaged, so that it affects no other project; with `peek` (the render window,
   * which changes nothing) it is only answered as damaged and left where it is.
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
   * `project`, at once and whole. With `create` the file must not be there yet (CONFLICT when the
   * id is taken, or when another version of the same play already has the name `meta.name`);
   * without it the file must be there (NOT_FOUND when it is not: the version was deleted
   * meanwhile). WRITE_FAILED (or NO_SPACE) when the file cannot be written.
   */
  'projects.save': {
    request: { id: string; meta: ProjectMeta; project: unknown; create: boolean };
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
   * Copies the project `id` as a new project called `name`: a new id and creation time, the same
   * project. Resolves to the copy as listed. The errors of `projects.rename`.
   */
  'projects.duplicate': { request: { id: string; name: string }; response: ProjectSummary };
  /** Moves the project file `id` (of `projects.list`) to the system's trash. */
  'projects.delete': { request: { id: string }; response: null };
  /**
   * What the project `id` can take along in a `.ordproject` file, for the export dialog: its asset
   * files (each with where it is used), its replay and the beatmap set, with their sizes.
   */
  'projects.exportPlan': { request: { id: string }; response: ProjectExportPlan };
  /**
   * Shows the save dialog and writes the project `id` as a `.ordproject` file with what `pack`
   * says: the asset files whose hashes it lists, the replay it was made for, the whole beatmap set
   * (read from the library or the osu! folders, never written). What is not packed is only named
   * and shows as missing where the project is opened (the replay is looked for by its hash, the
   * beatmap by its MD5). BAD_REQUEST for a file that cannot be packed (over the limit of one file,
   * or past the total) or that the project does not use. Resolves to what was written, or null when
   * the dialog was cancelled. NOT_FOUND when the project is not there; BAD_REQUEST for a project
   * file that cannot be read, or a beatmap set larger than a file may hold.
   */
  'projects.exportFile': {
    request: { id: string; pack: ProjectPack };
    response: ProjectExportResult | null;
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
   * folder, its replay and beatmap set to the library (through the checks of an import), and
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
  replay: boolean;
  beatmapSet: boolean;
}

/** A file the project could take along. */
export interface ProjectExportPlan {
  assets: {
    sha256: string;
    type: AssetType;
    /** The name the asset folder shows for it. */
    name: string;
    bytes: number;
    /** Where the project uses it ("Element Logo", "Clip Long sound"), at most a few. */
    usedBy: string[];
  }[];
  /** The replay file; null for the project of Auto, or when it cannot be read. */
  replay: { bytes: number } | null;
  /** The whole beatmap set; null when the library has none for the project. */
  beatmapSet: { bytes: number } | null;
}

/** What an export wrote. */
export interface ProjectExportResult {
  /** The file's name (without its folder). */
  fileName: string;
  /** The asset files packed, and those only named (too large to pack). */
  assets: { packed: number; named: number };
  /** Whether the replay is in the file (a project made for Auto has none to be in it). */
  replay: boolean;
  /** Whether the beatmap set is in the file. */
  beatmapSet: boolean;
  /** What the user is told: a replay or beatmap set that could not be included. */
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
  /** The replay: in the file, or already in the library (or neither: not for Auto). */
  replay: 'included' | 'in-library' | 'missing' | 'none';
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
  /** What the user is told: a replay or beatmap set that could not be imported. */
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
  'projects.exportPlan',
  'projects.exportFile',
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
