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
  /** The set's mapper. */
  readonly creator: string;
  /** The longest difficulty's length in seconds. */
  readonly lengthSeconds: number;
  readonly difficulties: readonly SiteMapDifficulty[];
  /** Absolute paths of the replay files of the set, played by the player the pictures show. */
  readonly replays: readonly string[];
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
  /** The moment of the map in the picture of the player and the first one of the studio (ms). */
  readonly playMomentMs: number;
  /** The set and difficulty selected in the library picture. */
  readonly detail: SiteMapChoice;
  /** Absolute path of the picture of the player of the replays. */
  readonly playerPicture: string;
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

/**
 * Whether `file` (a path of the manifest) names a place inside `folder`: not an absolute path,
 * not on another drive, not above the folder. `pathApi` is injected so a test can pick either
 * platform's rules; a name that merely starts with two dots is inside.
 */
export function isInsideFolder(
  folder: string,
  file: string,
  pathApi: Pick<typeof path, 'isAbsolute' | 'resolve' | 'relative' | 'sep'> = path,
): boolean {
  if (pathApi.isAbsolute(file)) return false;
  const relative = pathApi.relative(folder, pathApi.resolve(folder, file));
  return !(
    relative === '..' ||
    relative.startsWith(`..${pathApi.sep}`) ||
    pathApi.isAbsolute(relative)
  );
}

function fileOf(folder: string, value: unknown, where: string): string {
  const file = text(folder, value, where);
  if (!isInsideFolder(folder, file)) fail(folder, `${where} leaves the folder`);
  const absolute = path.resolve(folder, file);
  if (!existsSync(absolute)) fail(folder, `${where} ${file} is missing`);
  return absolute;
}

function setOf(folder: string, value: unknown, index: number): SiteMap {
  const where = `sets[${index}]`;
  const entry = record(folder, value, where);
  const archive = fileOf(folder, entry.file, `${where}.file`);
  if (entry.rankedStatus !== 'ranked') fail(folder, `${where}.rankedStatus must be "ranked"`);
  const difficulties = list(folder, entry.difficulties, `${where}.difficulties`).map((item, k) =>
    difficultyOf(folder, item, `${where}.difficulties[${k}]`),
  );
  if (difficulties.length === 0) fail(folder, `${where}.difficulties is empty`);
  const replays = list(folder, entry.replays ?? [], `${where}.replays`).map((file, k) =>
    fileOf(folder, file, `${where}.replays[${k}]`),
  );
  const lengthSeconds = entry.lengthSeconds;
  if (typeof lengthSeconds !== 'number' || !Number.isFinite(lengthSeconds) || lengthSeconds <= 0) {
    fail(folder, `${where}.lengthSeconds must be a positive number`);
  }
  return {
    archive,
    title: text(folder, entry.title, `${where}.title`),
    artist: text(folder, entry.artist, `${where}.artist`),
    creator: text(folder, entry.creator, `${where}.creator`),
    lengthSeconds,
    difficulties,
    replays,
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
  for (const [index, set] of sets.entries()) {
    const twin = sets.findIndex(
      (other) => other.archive === set.archive || other.title === set.title,
    );
    if (twin !== index) fail(folder, `sets[${index}] has the archive or title of sets[${twin}]`);
  }
  const shots = record(folder, manifest.shots, 'shots');
  const playMomentMs = record(folder, shots.play, 'shots.play').momentMs;
  if (typeof playMomentMs !== 'number' || !Number.isFinite(playMomentMs) || playMomentMs <= 0) {
    fail(folder, 'shots.play.momentMs must be a positive number');
  }
  return {
    sets,
    play: choiceOf(folder, shots.play, sets, 'shots.play'),
    playMomentMs,
    detail: choiceOf(folder, shots.detail, sets, 'shots.detail'),
    playerPicture: fileOf(
      folder,
      record(folder, manifest.player, 'player').picture,
      'player.picture',
    ),
  };
}

/**
 * Shortest played difficulty, by its last hit object (`checkSiteMapArchives`): the pictures mark
 * In at 6 s and Out at 24 s, and need room after Out.
 */
const MIN_PLAY_SECONDS = 30;

/** The start time of the last hit object of a `.osu` file, in seconds; 0 when it has none. */
function lastHitObjectSeconds(osu: string): number {
  const section = /^\[HitObjects\][^\n]*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(osu)?.[1] ?? '';
  let last = 0;
  for (const line of section.split(/\r?\n/)) {
    const time = Number(line.split(',')[2]);
    if (Number.isFinite(time) && time > last) last = time;
  }
  return last / 1000;
}

/**
 * Checks, in the archives, every difficulty a picture selects or makes an Auto replay of: its
 * `.osu` file exists and its `Version:` line is the name the manifest gives. A mismatch would
 * otherwise show up as a selector that finds nothing.
 */
export async function checkSiteMapArchives(maps: SiteMaps): Promise<void> {
  const checked = new Set<string>();
  const check = async (set: SiteMap, difficulty: SiteMapDifficulty): Promise<void> => {
    const key = `${set.archive}|${difficulty.file}`;
    if (checked.has(key)) return;
    checked.add(key);
    const folder = path.dirname(set.archive);
    let osu: string;
    try {
      osu = (await readArchiveFile(set.archive, difficulty.file)).toString('utf8');
    } catch (error) {
      if (error instanceof ArchiveFileMissing) {
        fail(folder, `${difficulty.file} is not in ${path.basename(set.archive)}`);
      }
      fail(
        folder,
        `${difficulty.file} cannot be read from ${path.basename(set.archive)} (${(error as Error).message})`,
      );
    }
    const version = /^Version:(.*)$/m.exec(osu)?.[1]?.trim();
    if (version !== difficulty.name) {
      fail(
        folder,
        `${difficulty.file} in ${path.basename(set.archive)} has the version "${version}", not "${difficulty.name}"`,
      );
    }
    if (set === maps.play.set && difficulty === maps.play.difficulty) {
      const seconds = lastHitObjectSeconds(osu);
      if (seconds < MIN_PLAY_SECONDS) {
        fail(
          folder,
          `the played difficulty ends its last hit object at ${seconds.toFixed(1)} s; it must last at least ${MIN_PLAY_SECONDS} s`,
        );
      }
    }
  };
  for (const { set, difficulty } of [maps.play, maps.detail]) await check(set, difficulty);
}

/** The largest file read out of a set archive (a `.osu` file). */
const MAX_READ_BYTES = 64 * 1024 * 1024;
/** The most entries an archive may list before it is refused as not a beatmap set. */
const MAX_ENTRIES = 10_000;

/** The archive holds no file of the name asked for (as opposed to an archive that cannot be read). */
class ArchiveFileMissing extends Error {}

/** The bytes of the file `name` inside the zip archive `archive`. */
export async function readArchiveFile(archive: string, name: string): Promise<Buffer> {
  const refused: Refuse = (problem) => new OrdError('INVALID_ARCHIVE', problem);
  const zip = await openZip(archive);
  try {
    const entry = (await listEntries(zip, MAX_ENTRIES, refused)).find(
      (candidate) => String(candidate.fileName) === name,
    );
    if (entry === undefined)
      throw new ArchiveFileMissing(`${name} is not in ${path.basename(archive)}`);
    return await readEntryBytes(zip, entry, MAX_READ_BYTES, refused);
  } finally {
    zip.close();
  }
}
