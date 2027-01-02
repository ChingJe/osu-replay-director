/**
 * Access to real-world test data (beatmap sets, skins, replays) that cannot be
 * committed to this repository for copyright reasons.
 *
 * The data lives in the folder named by `ORD_LOCAL_DATA`; by default that is a
 * folder called `local` next to the repository (`<repository>/../local`).
 * Suites that need a file are skipped when it is absent, unless
 * `ORD_REQUIRE_LOCAL_DATA=1` is set, in which case they fail instead, so a
 * missing folder can never turn a test run green silently. The one exception
 * is a file registered as optional in `LOCAL_FILES`.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, inject, it } from 'vitest';
import { osuPathEntry } from './osu-paths.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The file the workers note skipped real-data suites in (see `global-setup.ts`). */
    ordSkippedSuitesLog: string;
  }
}

/** A real-data suite that was skipped, and the files it was missing. */
interface SkippedSuite {
  readonly name: string;
  readonly missing: string;
}

/** Notes a skipped suite for the list at the end of the run (see `global-setup.ts`). */
export function noteSkipped(suite: SkippedSuite): void {
  // Absent when the run has no global setup that collects them (end-to-end tests).
  const log = inject('ordSkippedSuitesLog') as string | undefined;
  if (log) appendFileSync(log, `${JSON.stringify(suite)}\n`);
}

/** The suites noted in `log`, each once, sorted by name. */
export function readSkippedSuites(log: string): SkippedSuite[] {
  if (!existsSync(log)) return [];
  const byName = new Map<string, SkippedSuite>();
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    const suite = JSON.parse(line) as SkippedSuite;
    byName.set(suite.name, suite);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const LOCAL_DIR = process.env.ORD_LOCAL_DATA
  ? path.resolve(process.env.ORD_LOCAL_DATA)
  : path.resolve(REPO_ROOT, '..', 'local');

export const REQUIRE_LOCAL_DATA = process.env.ORD_REQUIRE_LOCAL_DATA === '1';

/**
 * The first file (in sorted order) directly inside `folder` of the local data
 * folder (default: the folder itself) whose name ends with `extension` and
 * contains `nameIncludes` (both case-insensitive), or null when there is none.
 */
function findLocalFile(extension: string, nameIncludes = '', folder = ''): string | null {
  const dir = path.join(LOCAL_DIR, folder);
  if (!existsSync(dir)) return null;
  const ext = extension.toLowerCase();
  const part = nameIncludes.toLowerCase();
  const found = readdirSync(dir)
    .sort()
    .find((entry) => {
      const lower = entry.toLowerCase();
      return lower.endsWith(ext) && lower.includes(part);
    });
  return found ? path.join(dir, found) : null;
}

/** A real-world file the tests use, found (or not) in the local data folder. */
export interface LocalFile {
  /** The absolute path, or null when the file is not in the folder. */
  readonly path: string | null;
  /** What the file is and how it is found, for skip and failure messages. */
  readonly description: string;
  /**
   * An optional file is a bonus: suites that need it are skipped when it is
   * missing even with `ORD_REQUIRE_LOCAL_DATA=1`.
   */
  readonly optional: boolean;
}

/** A folder of the local data folder, as a `LocalFile`. */
function localFolder(relative: string, description: string): LocalFile {
  const dir = path.join(LOCAL_DIR, relative);
  return { path: existsSync(dir) ? dir : null, description, optional: false };
}

function localFile(
  extension: string,
  nameIncludes: string,
  description: string,
  optional = false,
  folder = '',
): LocalFile {
  return { path: findLocalFile(extension, nameIncludes, folder), description, optional };
}

/**
 * The replay `key` of the manifest `<folder>/manifest.json`, whose
 * `replays.<key>.replayFile` names it relative to the manifest. Missing when
 * the manifest, the entry or the file is.
 */
function manifestReplay(folder: string, key: string): LocalFile {
  const description = `The replay "${key}" of ${folder}/manifest.json`;
  const manifest = path.join(LOCAL_DIR, folder, 'manifest.json');
  if (!existsSync(manifest)) return { path: null, description, optional: false };
  const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as {
    replays?: Record<string, { replayFile?: string }>;
  };
  const file = parsed.replays?.[key]?.replayFile;
  const resolved = file === undefined ? null : path.join(LOCAL_DIR, folder, file);
  return {
    path: resolved !== null && existsSync(resolved) ? resolved : null,
    description,
    optional: false,
  };
}

/**
 * An osu! installation named in `osu-paths.json` (`<key>` on Linux, `windows.<key>`
 * on Windows). Missing when the file, the entry or the folder is. The folder is the user's
 * own: tests only ever read it.
 */
function osuInstall(key: 'stable' | 'lazer', description: string): LocalFile {
  const file = path.join(LOCAL_DIR, 'osu-paths.json');
  if (!existsSync(file)) return { path: null, description, optional: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // Only the suites that need the folder fail (or skip), not every suite importing this module.
    return {
      path: null,
      description: `${description}; osu-paths.json is not valid JSON`,
      optional: false,
    };
  }
  const entry = osuPathEntry(parsed, key);
  const folder = entry !== undefined && existsSync(entry) ? entry : null;
  return { path: folder, description, optional: false };
}

/** One difficulty of a real beatmap set, with what the tests expect of it. */
export interface RealMapDifficulty {
  readonly version: string;
  /** The max combo osu-tools reports. */
  readonly maxCombo: number;
  /** The hit object counts and the difficulty multiplier; NaN unless asked for in `need`. */
  readonly total: number;
  readonly circles: number;
  readonly sliders: number;
  readonly spinners: number;
  readonly difficultyMultiplier: number;
}

/** What the tests expect of a real beatmap set (the `maps.<key>` entry of the manifest). */
export interface RealMapExpectation {
  readonly title: string;
  readonly artist: string;
  readonly previewTime: number;
  /** In the order of the manifest, easiest first; the last one is the hardest. */
  readonly difficulties: readonly RealMapDifficulty[];
}

/** Which fields of a map entry a suite reads, besides each difficulty's `version` and `maxCombo`. */
export interface RealMapNeeds {
  /** `title`, `artist` and `previewTime`. */
  readonly meta?: boolean;
  /** Each difficulty's `total`, `circles`, `sliders` and `spinners`. */
  readonly counts?: boolean;
  /** Each difficulty's `difficultyMultiplier`. */
  readonly multiplier?: boolean;
}

/** What the tests expect of the real skin's `skin.ini` (the `skins.<key>` entry). */
export interface RealSkinExpectation {
  readonly name: string;
  readonly author: string;
}

interface RealDataManifest {
  files?: Record<string, { extension?: string; nameIncludes?: string }>;
  maps?: Record<string, Record<string, unknown>>;
  skins?: Record<string, Record<string, unknown>>;
}

let realDataManifestCache: RealDataManifest | undefined;

/**
 * `real-data.manifest.json` of the local data folder: how to find the real beatmap sets and
 * skin (`files.<key>`: `extension` and a lower-case `nameIncludes`) and what the tests expect of
 * them (`maps.<key>`, `skins.<key>`). Empty when the manifest is missing or cannot be parsed
 * (one line says why), so the suites that need it are skipped, or fail with
 * `ORD_REQUIRE_LOCAL_DATA=1`, instead of every test file importing this module failing.
 */
function realDataManifest(): RealDataManifest {
  if (realDataManifestCache === undefined) {
    const file = path.join(LOCAL_DIR, 'real-data.manifest.json');
    realDataManifestCache = {};
    if (existsSync(file)) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          throw new Error('the top level is not an object');
        }
        realDataManifestCache = parsed as RealDataManifest;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.warn(`Ignoring real-data.manifest.json (${file}): ${reason}`);
      }
    }
  }
  return realDataManifestCache;
}

/** The file `key` of `real-data.manifest.json`, found by the extension and name part it gives. */
function manifestFile(key: string, description: string, optional = false): LocalFile {
  const entry = realDataManifest().files?.[key];
  const described = `${description} (entry "${key}" of real-data.manifest.json)`;
  if (entry?.extension === undefined) return { path: null, description: described, optional };
  return localFile(entry.extension, entry.nameIncludes ?? '', described, optional);
}

/** Whether the file `key` is listed in the manifest and present, so its expectations must hold. */
function manifestFileFound(key: string): boolean {
  const entry = realDataManifest().files?.[key];
  return (
    entry?.extension !== undefined &&
    findLocalFile(entry.extension, entry.nameIncludes ?? '') !== null
  );
}

function expectString(entry: Record<string, unknown>, field: string, where: string): string {
  const value = entry[field];
  if (typeof value !== 'string' || value === '') {
    throw new Error(`real-data.manifest.json: ${where}.${field} must be a non-empty string`);
  }
  return value;
}

function expectNumber(entry: Record<string, unknown>, field: string, where: string): number {
  const value = entry[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`real-data.manifest.json: ${where}.${field} must be a number`);
  }
  return value;
}

/**
 * The expectations for the real beatmap set `key`. When the set's file is listed and present,
 * a missing entry, an empty `difficulties` or a missing field in `need` throws, so a damaged
 * manifest can never leave a suite green with no cases. Without the file the result is empty
 * (the suite is skipped, or fails for the missing file).
 */
export function realMapExpectation(key: string, need: RealMapNeeds = {}): RealMapExpectation {
  if (!manifestFileFound(key)) {
    return { title: '', artist: '', previewTime: 0, difficulties: [] };
  }
  const where = `maps.${key}`;
  const entry = realDataManifest().maps?.[key];
  if (entry === undefined) throw new Error(`real-data.manifest.json: ${where} is missing`);
  const list = entry.difficulties;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`real-data.manifest.json: ${where}.difficulties must not be empty`);
  }
  const difficulties = list.map((raw: unknown, index): RealMapDifficulty => {
    const item = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const at = `${where}.difficulties[${index}]`;
    const number = (field: string, wanted: boolean): number =>
      wanted ? expectNumber(item, field, at) : Number.NaN;
    return {
      version: expectString(item, 'version', at),
      maxCombo: expectNumber(item, 'maxCombo', at),
      total: number('total', need.counts === true),
      circles: number('circles', need.counts === true),
      sliders: number('sliders', need.counts === true),
      spinners: number('spinners', need.counts === true),
      difficultyMultiplier: number('difficultyMultiplier', need.multiplier === true),
    };
  });
  return {
    title: need.meta === true ? expectString(entry, 'title', where) : '',
    artist: need.meta === true ? expectString(entry, 'artist', where) : '',
    previewTime: need.meta === true ? expectNumber(entry, 'previewTime', where) : 0,
    difficulties,
  };
}

/** `[version, maxCombo]` of each difficulty, for `it.each`. */
export function maxCombos(map: RealMapExpectation): [string, number][] {
  return map.difficulties.map((difficulty) => [difficulty.version, difficulty.maxCombo]);
}

/** The expectations for the real skin `key`; throws like `realMapExpectation` when damaged. */
export function realSkinExpectation(key: string): RealSkinExpectation {
  if (!manifestFileFound(key)) return { name: '', author: '' };
  const where = `skins.${key}`;
  const entry = realDataManifest().skins?.[key];
  if (entry === undefined) throw new Error(`real-data.manifest.json: ${where} is missing`);
  return { name: expectString(entry, 'name', where), author: expectString(entry, 'author', where) };
}

/**
 * Every real-world file the tests use. Suites name the files they need from
 * here, so the file names and the required/optional split live in one place.
 */
export const LOCAL_FILES = {
  /**
   * The manifest of the synthetic media samples (`node scripts/make-media-samples.mjs`): the
   * samples in the same folder and what ffprobe says of each.
   */
  mediaSampleManifest: localFile(
    '.json',
    'manifest',
    'The media sample manifest (media-samples/manifest.json, made by scripts/make-media-samples.mjs)',
    false,
    'media-samples',
  ),
  /** A recording as OBS writes it to Matroska (the first `.mkv` of `test-videos`): several sound tracks. */
  recordedMatroska: localFile(
    '.mkv',
    '',
    'A recorded video (an .mkv file in test-videos)',
    true,
    'test-videos',
  ),
  /**
   * A video as a screen recorder writes it (the first `.mp4` of `test-videos`): large, with
   * B-frames and a data stream next to the sound, the kind of file the synthetic test videos
   * are not.
   */
  recordedVideo: localFile(
    '.mp4',
    '',
    'A recorded video (an .mp4 file in test-videos)',
    false,
    'test-videos',
  ),
  /**
   * A real beatmap set with several difficulties (`real-data.manifest.json`: `files.realMapOsz`,
   * and what the tests expect of it in `maps.realMapOsz`).
   */
  realMapOsz: manifestFile('realMapOsz', 'The real beatmap set (an .osz)'),
  /** A real skin (`files.realSkinOsk`; its `skin.ini` expectations in `skins.realSkinOsk`). */
  realSkinOsk: manifestFile('realSkinOsk', 'The real skin (an .osk)'),
  /**
   * A second real beatmap set (`files.realMapExtraOsz`, `maps.realMapExtraOsz`), the map the
   * natural cursor style's motion measures were first taken on. Optional.
   */
  realMapExtraOsz: manifestFile('realMapExtraOsz', 'The second real beatmap set (an .osz)', true),
  /** Any beatmap set: the first `.osz` in the folder. */
  anyOsz: localFile('.osz', '', 'An .osz file'),
  /** Any skin: the first `.osk` in the folder. */
  anyOsk: localFile('.osk', '', 'An .osk file'),
  /**
   * The manifest of two replays downloaded from the osu! API
   * (`api-test/manifest.json`): `replays.<key>` holds each replay's
   * `replayFile` (relative to the manifest) and the values it is expected
   * to parse to, so no player's score is written into this repository.
   */
  apiSampleManifest: localFile(
    '.json',
    'manifest',
    'The API sample manifest (api-test/manifest.json)',
    false,
    'api-test',
  ),
  /**
   * Real answers of the osu! API recorded once (`api-fixtures/manifest.json`): `requests[]`
   * names each saved answer (`file`, relative to the manifest) with the request it answers,
   * `calls[]` the client calls made with what each maps to, and `downloads[]` each downloaded
   * replay's header beside its score. The players' names and ids stay out of this repository.
   */
  apiFixturesManifest: localFile(
    '.json',
    'manifest',
    'The recorded osu! API answers (api-fixtures/manifest.json)',
    false,
    'api-fixtures',
  ),
  /**
   * Real answers of the osu! API for a profile with badges and a custom cover
   * (`api-fixtures-badges/manifest.json`, the layout of `api-fixtures/`): what the cards read of
   * a profile beyond what the first recording has. Names and ids stay out of this repository.
   */
  apiFixturesBadgesManifest: localFile(
    '.json',
    'manifest',
    'The recorded osu! API answers of a profile with badges (api-fixtures-badges/manifest.json)',
    false,
    'api-fixtures-badges',
  ),
  /**
   * Real answers of the osu! API for players, beatmaps, scores and leaderboard places of many
   * kinds, chosen by category (api-fixtures-variety/manifest.json), that the look checks draw the
   * cards, thumbnails and HUD looks from. Other players' data: it stays in the local folder.
   */
  apiFixturesVarietyManifest: localFile(
    '.json',
    'manifest',
    'The recorded osu! API answers of many kinds of players (api-fixtures-variety/manifest.json)',
    false,
    'api-fixtures-variety',
  ),
  /** The stable replay `stableSample` of the API sample manifest. */
  apiStableOsr: manifestReplay('api-test', 'stableSample'),
  /** The lazer replay `lazerSample` of the API sample manifest, on the same beatmap. */
  apiLazerOsr: manifestReplay('api-test', 'lazerSample'),
  /**
   * The manifest of a set of replays downloaded from the osu! API, with the
   * score of each as the API reports it (`replays[]`, each with
   * `replayFile` relative to the manifest). Optional.
   */
  replaySetManifest: localFile(
    '.json',
    'manifest',
    'A replay set manifest (validation/manifest.json)',
    true,
    'validation',
  ),
  /**
   * Where the osu! installations are (`osu-paths.json`: `stable`, the stable
   * folder whose `Songs` holds the beatmaps the replay sets are played on).
   * Only read.
   */
  osuPaths: localFile('.json', 'osu-paths', 'The osu! folder paths (osu-paths.json)'),
  /**
   * The user's osu! stable folder (the `stable` entry of `osu-paths.json`), with `osu!.db`,
   * Songs, Skins, `Data/r` and Replays. Only read.
   */
  stableInstall: osuInstall(
    'stable',
    'The osu! stable folder named by osu-paths.json ("stable"; "windows.stable" on Windows)',
  ),
  /**
   * The user's osu!lazer data folder (the `lazer` entry of `osu-paths.json`), holding
   * `client.realm` and `files/`. Only read; its database is copied before it is opened.
   */
  lazerInstall: osuInstall(
    'lazer',
    'The osu!lazer data folder named by osu-paths.json ("lazer"; "windows.lazer" on Windows)',
  ),
  /**
   * The expected sizes of the user's osu! installations (`osu-install.manifest.json`), such as
   * `stable.beatmapSets` or `lazer.scores`. The counts stay out of this repository; tests check
   * the same order of magnitude, as the installations grow.
   */
  osuInstallManifest: localFile(
    '.json',
    'osu-install.manifest',
    'The osu! installation manifest (osu-install.manifest.json)',
  ),
  /**
   * Official star ratings and SS pp (from osu-tools) of beatmaps in the stable Songs folder
   * (`pp/official.manifest.json`: `beatmaps[]` with `osuPath` relative to Songs, `md5`, `mods`
   * and the values), so the helper can be compared with osu! on real beatmaps.
   */
  ppOfficialManifest: localFile(
    '.json',
    'official.manifest',
    'The official pp manifest (pp/official.manifest.json)',
    false,
    'pp',
  ),
  /**
   * Real replays the engine reproduces exactly, with the pp osu-tools gives them
   * (`pp/plays.manifest.json`): `cases[]`, each with `replayFile` (relative to the local data
   * folder), `osuPath` (relative to the stable Songs folder), the final `pp`, and `partial[]`
   * checks in the middle of the play.
   */
  ppPlaysManifest: localFile(
    '.json',
    'plays.manifest',
    'The pp manifest of real plays (pp/plays.manifest.json)',
    false,
    'pp',
  ),
  /**
   * Beatmaps with an online offset, as the osu! databases of this computer say
   * (`online-offset/online-offset.manifest.json`; see `offset-manifest.ts`).
   */
  onlineOffsetManifest: localFile(
    '.json',
    'online-offset.manifest',
    'The beatmaps with an online offset (online-offset/online-offset.manifest.json)',
    false,
    'online-offset',
  ),
  /**
   * Real songs for the loudness test (`audio/loudness.manifest.json`): `songs[]`, each with
   * `audioPath` relative to the stable Songs folder.
   */
  loudnessManifest: localFile(
    '.json',
    'loudness.manifest',
    'The loudness test songs (audio/loudness.manifest.json)',
    false,
    'audio',
  ),
  /**
   * Failed plays in the stable Replays folder (`failed-replays/manifest.json`): `replays[]`,
   * each with `replayFile` (`stable:Replays/<name>`, relative to the stable folder) and whether
   * the engine reproduced its header (`reproduced`: counts and max combo; `scoreReproduced`).
   */
  failedReplaysManifest: localFile(
    '.json',
    'manifest',
    'The failed replays manifest (failed-replays/manifest.json)',
    false,
    'failed-replays',
  ),
  /**
   * Failed osu!lazer plays (`multiplayer-fail/manifest.json`): `replays[]`, each with its
   * `replayFile` and `beatmapFile` (relative to the manifest), the header's `statistics`
   * (great, ok, meh, miss), how many results it `judged` and `judgeable`, and whether it
   * `continued` after failing (a multiplayer play) or stopped (a single-player one).
   */
  multiplayerFailManifest: localFile(
    '.json',
    'manifest',
    'The failed lazer plays manifest (multiplayer-fail/manifest.json)',
    false,
    'multiplayer-fail',
  ),
  /**
   * Stable replays whose judgement depends on when a slider's end is judged
   * (`stable-judgement/manifest.json`): `replays[]`, each with `replayFile`
   * (`stable:Data/r/<name>`, relative to the stable folder), the `object` (a
   * slider) whose final `result` and `headHit` are checked.
   */
  stableJudgementManifest: localFile(
    '.json',
    'manifest',
    'The stable judgement manifest (stable-judgement/manifest.json)',
    false,
    'stable-judgement',
  ),
  /**
   * The manifest of the replay set r1 (`r1/manifest.json`): `replays[]`, each with its
   * `replayFile` (relative to the manifest), `client`, `mods` and `osuPath` (its beatmap,
   * relative to the stable Songs folder).
   */
  replaySetR1Manifest: localFile(
    '.json',
    'manifest',
    'The replay set r1 manifest (r1/manifest.json)',
    false,
    'r1',
  ),
  /** The first replay set: stable and lazer replays of top plays (`r1/replays`). */
  replaySetR1: localFolder('r1/replays', 'The replay set r1 (r1/replays)'),
  /**
   * The replay set held out while the rules were fitted to r1, with the
   * mods r1 lacks (`validation/replays`).
   */
  replaySetValidation: localFolder(
    'validation/replays',
    'The validation replay set (validation/replays)',
  ),
  /**
   * The stored digests of the engine's events on the replay sets
   * (`digests/judgement-events.json`; see `test-support/judgement-digest.ts`).
   */
  judgementDigests: localFile(
    '.json',
    'judgement-events',
    'The judgement digests of the replay sets (digests/judgement-events.json)',
    false,
    'digests',
  ),
  /**
   * Beatmap sets of the user's library that ship skin elements in their folder
   * (`beatmap-skins/manifest.json`): `sets[]`, each with its `stableFolder` (relative to the
   * stable Songs folder), the `md5` of a difficulty (the same set in lazer has it too), the
   * still `images` and the `animations` (`separator`, `frames`) the folder serves, and
   * elements it does not serve (`absent`). The names stay out of this repository.
   */
  beatmapSkinsManifest: localFile(
    '.json',
    'manifest',
    'The beatmap skin manifest (beatmap-skins/manifest.json)',
    false,
    'beatmap-skins',
  ),
  /**
   * The cases of the frame baselines (`frame-baselines/cases.json`): which plays are exported
   * as default projects and how, for `e2e/default-frames.e2e.ts`. The baselines are written
   * beside it. Nothing of it is in this repository.
   */
  frameBaselineCases: localFile(
    '.json',
    'cases',
    'The frame baseline cases (frame-baselines/cases.json)',
    false,
    'frame-baselines',
  ),
  /** The osu! API's records of r1's beatmaps, with their max combo (`r1/api/beatmap`). */
  beatmapRecordsR1: localFolder(
    'r1/api/beatmap',
    "The osu! API's beatmap records (r1/api/beatmap)",
  ),
} as const satisfies Record<string, LocalFile>;

/** The path of a file a running suite needs (its `describeWithLocalData` checked it is there). */
export function localPath(file: LocalFile): string {
  if (file.path === null) throw new Error(`${file.description} not found in ${LOCAL_DIR}`);
  return file.path;
}

/**
 * `describe` for suites that need local data: runs normally when every file
 * in `files` was found, and is skipped otherwise, except that a missing
 * required (not optional) file fails the suite when `ORD_REQUIRE_LOCAL_DATA=1`.
 */
export function describeWithLocalData(
  name: string,
  files: readonly LocalFile[],
  suite: () => void,
): void {
  const missing = files.filter((file) => file.path === null);
  if (missing.length === 0) {
    describe(name, suite);
    return;
  }
  const missingRequired = missing.filter((file) => !file.optional);
  const list = missing.map((file) => file.description).join('; ');
  if (missingRequired.length > 0 && REQUIRE_LOCAL_DATA) {
    describe(name, () => {
      it('has the required local test data', () => {
        const required = missingRequired.map((file) => file.description).join('; ');
        throw new Error(`${required} not found in ${LOCAL_DIR} (ORD_REQUIRE_LOCAL_DATA=1)`);
      });
    });
    return;
  }
  const optional = missingRequired.length === 0 ? ' (optional)' : '';
  console.warn(`Skipping "${name}": ${list} not found in ${LOCAL_DIR}${optional}`);
  noteSkipped({ name, missing: list });
  // The suite body is not run: it may read the missing files while collecting its tests.
  describe.skip(name, () => {
    it('is skipped', () => {});
  });
}
