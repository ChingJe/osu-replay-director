// The beatmap sets of the pictures of the manual site: real ranked sets of Featured Artists,
// packed as `.osz` files in the `site-maps` folder of the local data folder and named by its
// `manifest.json`. Nothing of them is in this repository; this module only reads the manifest,
// and fails with a message that says what to fix.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { OrdError } from '../packages/server/src/errors.ts';
import { listEntries, openZip, readEntryBytes } from '../packages/server/src/fs/zip.ts';
import type { Refuse } from '../packages/server/src/fs/zip.ts';
import { LOCAL_DIR } from './local-data.ts';

/** The one manifest layout this module reads. */
const SITE_MAPS_MANIFEST_VERSION = 1;

/** One difficulty of a set. */
export interface SiteMapDifficulty {
  readonly name: string;
  /** The `.osu` file's name inside the archive. */
  readonly file: string;
  readonly stars: number;
}

/** One beatmap set: the archive, what the library shows of it, and which Auto replays to make. */
export interface SiteMap {
  /** Absolute path of the `.osz` file. */
  readonly archive: string;
  readonly title: string;
  readonly artist: string;
  readonly difficulties: readonly SiteMapDifficulty[];
  /** Names of the difficulties that get an Auto replay file in the library. */
  readonly autoReplays: readonly string[];
}

/** A difficulty of a set, picked for a picture. */
export interface SiteMapChoice {
  readonly set: SiteMap;
  readonly difficulty: SiteMapDifficulty;
}

export interface SiteMaps {
  readonly sets: readonly SiteMap[];
  /** The map the player and the studio pictures show. */
  readonly play: SiteMapChoice;
  /** The set and difficulty selected in the library picture. */
  readonly detail: SiteMapChoice;
}

/** The folder of the site maps inside the local data folder `localDir`. */
export function siteMapsFolder(localDir: string = LOCAL_DIR): string {
  return path.join(localDir, 'site-maps');
}

function fail(folder: string, problem: string): never {
  throw new Error(
    `The beatmap sets for the site pictures are not usable: ${problem} (folder: ${folder}). ` +
      'The pictures are never taken with made-up beatmaps; set ORD_LOCAL_DATA to a folder ' +
      'with a site-maps folder that holds manifest.json and the sets it names.',
  );
}

function text(folder: string, value: unknown, where: string): string {
  if (typeof value !== 'string' || value === '') fail(folder, `${where} must be a non-empty text`);
  return value;
}

function list(folder: string, value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) fail(folder, `${where} must be a list`);
  return value;
}

function record(folder: string, value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(folder, `${where} must be an object`);
  }
  return value as Record<string, unknown>;
}

function difficultyOf(folder: string, value: unknown, where: string): SiteMapDifficulty {
  const entry = record(folder, value, where);
  const stars = entry.stars;
  if (typeof stars !== 'number' || !Number.isFinite(stars) || stars <= 0) {
    fail(folder, `${where}.stars must be a positive number`);
  }
  return {
    name: text(folder, entry.name, `${where}.name`),
    file: text(folder, entry.file, `${where}.file`),
    stars,
  };
}

function setOf(folder: string, value: unknown, index: number): SiteMap {
  const where = `sets[${index}]`;
  const entry = record(folder, value, where);
  const file = text(folder, entry.file, `${where}.file`);
  const archive = path.resolve(folder, file);
  if (path.relative(folder, archive).startsWith('..'))
    fail(folder, `${where}.file leaves the folder`);
  if (!existsSync(archive)) fail(folder, `${where}.file ${file} is missing`);
  if (entry.rankedStatus !== 'ranked') fail(folder, `${where}.rankedStatus must be "ranked"`);
  const difficulties = list(folder, entry.difficulties, `${where}.difficulties`).map((item, k) =>
    difficultyOf(folder, item, `${where}.difficulties[${k}]`),
  );
  if (difficulties.length === 0) fail(folder, `${where}.difficulties is empty`);
  const autoReplays = list(folder, entry.autoReplays ?? [], `${where}.autoReplays`).map(
    (name, k) => {
      const wanted = text(folder, name, `${where}.autoReplays[${k}]`);
      if (!difficulties.some((difficulty) => difficulty.name === wanted)) {
        fail(folder, `${where}.autoReplays[${k}] names no difficulty of the set`);
      }
      return wanted;
    },
  );
  return {
    archive,
    title: text(folder, entry.title, `${where}.title`),
    artist: text(folder, entry.artist, `${where}.artist`),
    difficulties,
    autoReplays,
  };
}

function choiceOf(
  folder: string,
  value: unknown,
  sets: readonly SiteMap[],
  where: string,
): SiteMapChoice {
  const entry = record(folder, value, where);
  const archive = path.resolve(folder, text(folder, entry.file, `${where}.file`));
  const set = sets.find((candidate) => candidate.archive === archive);
  if (set === undefined) fail(folder, `${where}.file is not one of the sets`);
  const name = text(folder, entry.difficulty, `${where}.difficulty`);
  const difficulty = set.difficulties.find((candidate) => candidate.name === name);
  if (difficulty === undefined) fail(folder, `${where}.difficulty is not a difficulty of the set`);
  return { set, difficulty };
}

/**
 * Reads `manifest.json` of the site maps folder `folder` and checks it, including that every
 * archive it names exists. Throws an error that names the problem.
 */
export function readSiteMaps(folder: string = siteMapsFolder()): SiteMaps {
  const manifestFile = path.join(folder, 'manifest.json');
  if (!existsSync(folder)) fail(folder, 'the folder does not exist');
  if (!existsSync(manifestFile)) fail(folder, 'manifest.json is missing');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestFile, 'utf8'));
  } catch (error) {
    fail(folder, `manifest.json is not valid JSON (${(error as Error).message})`);
  }
  const manifest = record(folder, parsed, 'the manifest');
  if (manifest.version !== SITE_MAPS_MANIFEST_VERSION) {
    fail(folder, `the manifest version must be ${SITE_MAPS_MANIFEST_VERSION}`);
  }
  const sets = list(folder, manifest.sets, 'sets').map((item, index) => setOf(folder, item, index));
  if (sets.length === 0) fail(folder, 'sets is empty');
  const shots = record(folder, manifest.shots, 'shots');
  return {
    sets,
    play: choiceOf(folder, shots.play, sets, 'shots.play'),
    detail: choiceOf(folder, shots.detail, sets, 'shots.detail'),
  };
}

/** The largest file read out of a set archive (a `.osu` file). */
const MAX_READ_BYTES = 64 * 1024 * 1024;
const MAX_ENTRIES = 10_000;

/** The bytes of the file `name` inside the zip archive `archive`. */
export async function readArchiveFile(archive: string, name: string): Promise<Buffer> {
  const refused: Refuse = (problem) => new OrdError('INVALID_ARCHIVE', problem);
  const zip = await openZip(archive);
  try {
    const entry = (await listEntries(zip, MAX_ENTRIES, refused)).find(
      (candidate) => String(candidate.fileName) === name,
    );
    if (entry === undefined) throw new Error(`${name} is not in ${path.basename(archive)}`);
    return await readEntryBytes(zip, entry, MAX_READ_BYTES, refused);
  } finally {
    zip.close();
  }
}
