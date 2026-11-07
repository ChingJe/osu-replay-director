/**
 * Taking a project to another computer: writing a project as a `.ordproject` file and importing
 * one (see core's `project-archive.ts` for what the file holds).
 *
 * Exporting packs the project, the asset files it names, the replay it was made for and, when
 * asked, the beatmap set. Everything is read from the library and the osu! folders; nothing is
 * written but the file.
 *
 * Importing is two steps, as for a layout preset file: a preview that reads and checks the whole
 * file and writes nothing, and the import itself, which reads and checks it again, refuses it
 * if it is no longer the file previewed (by its SHA-256), and only then writes: the asset files
 * (in one turn of the asset folder, so that no removal of unused files comes between), the
 * replay and the beatmap set (through the importer's own checks), and the project. The beatmap
 * is otherwise looked for by its MD5 among everything the library lists, osu! folders included.
 */

import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  MAX_PROJECT_TEXT,
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_LIMITS,
  PROJECT_ARCHIVE_VERSION,
  isSafeSegment,
  ordUrl,
  parseProjectKey,
  planPacking,
  replayUrl,
} from '@ord/core';
import type {
  BeatmapSetInfo,
  LibraryKind,
  LayoutPresetAsset,
  ProjectArchive,
  ProjectBeatmapState,
  ProjectExportPlan,
  ProjectExportResult,
  ProjectPack,
  ProjectImportPreview,
  ProjectImportResult,
  ProjectSummary,
  ReplayInfo,
} from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { OrdError } from '../errors.ts';
import type { LibraryService } from '../library/library.ts';
import { hashFile } from '../file-hash.ts';
import { ZipStream } from '../zip.ts';
import { readProjectArchive, writeProjectArchive } from './archive.ts';
import { usesOf } from './uses.ts';
import { projectIdOf } from './store.ts';
import type { ProjectStore } from './store.ts';

export interface ProjectTransferOptions {
  store: ProjectStore;
  assets: AssetLibrary;
  library: Pick<
    LibraryService,
    'listBeatmapSets' | 'listReplays' | 'beatmapSetManifest' | 'importPaths'
  >;
  /** The file an `ord://` URL names (the library's and the osu! folders' files); null if none. */
  resolveFile(url: string): Promise<string | null>;
  /** The version of the application, written to the files. */
  appVersion: string;
  /** The project list changed. */
  onChange(): void;
  warn(message: string, error?: unknown): void;
}

/** The hash of the replay file or the MD5 of the difficulty a project key names. */
function keyPart(key: string): string {
  const target = parseProjectKey(key);
  if (target === null) throw new OrdError('BAD_REQUEST', 'That is not a project key.');
  return target.kind === 'replay' ? target.hash : target.md5;
}

/** `title` of a copy (`n` is its suffix): the title of the play with " (copy n)". */
function copyTitle(title: string, n: string | null | undefined): string {
  const plain = title.replace(/ \(copy [0-9a-z]+\)$/, '');
  return `${plain.slice(0, MAX_PROJECT_TEXT - 12)} (copy ${n ?? ''})`.replace(
    ' (copy )',
    ' (copy)',
  );
}

/** The key without the suffix of a copy. */
function baseKey(key: string): string {
  return key.split('~')[0]!;
}

/** The difficulty with `md5` among the library's sets; the set that lists it first. */
function setWith(sets: readonly BeatmapSetInfo[], md5: string): BeatmapSetInfo | undefined {
  return sets.find((set) => set.difficulties.some((difficulty) => difficulty.md5 === md5));
}

/** The replay listed under the file hash `hash`, in any source. */
function replayWith(replays: readonly ReplayInfo[], hash: string): ReplayInfo | undefined {
  return replays.find((replay) =>
    [replay.id, ...(replay.alsoIn ?? [])].some((id) => id.endsWith(`:${hash}`)),
  );
}

export class ProjectTransfer {
  readonly #options: ProjectTransferOptions;

  constructor(options: ProjectTransferOptions) {
    this.#options = options;
  }

  /** The beatmap's MD5 the project was made for: from its facts, else from its replay. */
  async #md5Of(key: string, meta: { beatmapMd5: string | null }): Promise<string | null> {
    if (key.startsWith('auto:')) return keyPart(key);
    if (meta.beatmapMd5 !== null) return meta.beatmapMd5;
    const replay = replayWith(await this.#options.library.listReplays(), keyPart(key));
    return replay?.beatmapMd5 ?? null;
  }

  /** The replay file of a `replay:` key: where it is, and what it holds; null when not found. */
  async #replayFile(key: string): Promise<{ file: string; bytes: number; sha256: string } | null> {
    const replay = replayWith(await this.#options.library.listReplays(), keyPart(key));
    if (replay === undefined) return null;
    for (const id of [replay.id, ...(replay.alsoIn ?? [])]) {
      let file: string | null;
      try {
        file = await this.#options.resolveFile(replayUrl(id));
      } catch {
        continue;
      }
      if (file === null) continue;
      try {
        const held = await hashFile(file);
        if (held.bytes > 0 && held.bytes <= PROJECT_ARCHIVE_LIMITS.replayBytes) {
          return { file, ...held };
        }
      } catch (error) {
        this.#options.warn(`The replay ${id} could not be read for an export.`, error);
      }
    }
    return null;
  }

  /** The files of the beatmap set `set` as the library keeps them: their names in the set and where they are. */
  async #beatmapSetFiles(
    set: BeatmapSetInfo,
  ): Promise<{ name: string; file: string; bytes: number }[]> {
    const { files } = await this.#options.library.beatmapSetManifest(set.id);
    const found: { name: string; file: string; bytes: number }[] = [];
    const seen = new Set<string>();
    for (const actual of Object.values(files)) {
      if (seen.has(actual) || !actual.split('/').every(isSafeSegment)) continue;
      seen.add(actual);
      const file = await this.#options.resolveFile(ordUrl('songs', set.id, actual));
      if (file === null) continue;
      found.push({ name: actual, file, bytes: (await stat(file)).size });
    }
    return found;
  }

  /**
   * Writes the beatmap set `set` as an archive (an `.osz`) to `target`: every file of the set,
   * read from where the library keeps it. BAD_REQUEST when the set is larger than a project file
   * may hold.
   */
  async #writeBeatmapSet(set: BeatmapSetInfo, target: string): Promise<void> {
    const files = await this.#beatmapSetFiles(set);
    if (
      files.reduce((sum, entry) => sum + entry.bytes, 0) > PROJECT_ARCHIVE_LIMITS.beatmapSetBytes
    ) {
      throw new OrdError(
        'BAD_REQUEST',
        'The beatmap set is larger than a project file may hold; export without it.',
      );
    }
    const handle = await open(target, 'wx');
    try {
      const zip = new ZipStream(handle);
      for (const entry of files) await zip.addStoredFile(entry.name, entry.file);
      await zip.finish();
    } finally {
      await handle.close();
    }
  }

  /** The stored project `id`, and the asset files it names that the library has. */
  async #forExport(id: string) {
    const { store, assets } = this.#options;
    const key = await store.keyOf(id);
    if (key === null) {
      throw new OrdError('NOT_FOUND', 'That project is not there (or cannot be read).');
    }
    const stored = await store.get(key);
    if (stored.status !== 'ok') {
      throw new OrdError(
        'BAD_REQUEST',
        'That project file cannot be read, so it cannot be exported.',
      );
    }
    // The files of the asset folder the project names (the hashes written anywhere in it).
    const named = new Set(JSON.stringify(stored.project).match(/[0-9a-f]{64}/g) ?? []);
    const present = (await assets.list()).filter((asset) => named.has(asset.sha256));
    return { key, stored, present };
  }

  /** What project `id` can take along, with sizes and where each file is used. */
  async exportPlan(id: string): Promise<ProjectExportPlan> {
    const { key, stored, present } = await this.#forExport(id);
    let replay: { bytes: number } | null = null;
    if (key.startsWith('replay:')) {
      const found = await this.#replayFile(key);
      replay = found === null ? null : { bytes: found.bytes };
    }
    const md5 = await this.#md5Of(key, stored.meta);
    const set =
      md5 === null ? undefined : setWith(await this.#options.library.listBeatmapSets(), md5);
    const beatmapSet =
      set === undefined
        ? null
        : {
            bytes: (await this.#beatmapSetFiles(set)).reduce((sum, entry) => sum + entry.bytes, 0),
          };
    return {
      assets: present.map(({ sha256, type, name, bytes }) => ({
        sha256,
        type,
        name,
        bytes,
        usedBy: usesOf(stored.project, sha256),
      })),
      replay,
      beatmapSet,
    };
  }

  /**
   * Writes the project file `id` as the `.ordproject` file `file` with what `pack` chooses. The
   * choice is checked here, not trusted: a file that is not the project's, or that cannot be
   * packed within the limits, is refused. What cannot be included (a replay that cannot be read,
   * a beatmap set the library does not have) is left out and told in the result's notices.
   */
  async exportFile(id: string, pack: ProjectPack, file: string): Promise<ProjectExportResult> {
    const { assets } = this.#options;
    const { key, stored, present } = await this.#forExport(id);
    const notices: string[] = [];
    const chosen = new Set(pack.assets);
    const known = new Set(present.map((asset) => asset.sha256));
    for (const sha256 of chosen) {
      if (!known.has(sha256)) {
        throw new OrdError('BAD_REQUEST', 'A file to pack is not one the project uses.');
      }
    }
    const plan = planPacking(present, {
      exclude: new Set(present.filter((a) => !chosen.has(a.sha256)).map((a) => a.sha256)),
    });
    for (const sha256 of chosen) {
      if (!plan.packed.has(sha256)) {
        throw new OrdError(
          'BAD_REQUEST',
          'A file chosen to be packed is over the limit of one file (300 MB) or would take the files past 1 GB in all.',
        );
      }
    }
    const archived: LayoutPresetAsset[] = present.map(({ sha256, type, name, bytes }) => ({
      sha256,
      type,
      name,
      bytes,
      packed: plan.packed.has(sha256),
    }));
    let replay: { file: string; bytes: number; sha256: string } | null = null;
    if (pack.replay && key.startsWith('replay:')) {
      replay = await this.#replayFile(key);
      if (replay === null) {
        notices.push('The replay could not be read, so it is not in the file.');
      }
    }
    const scratch = await mkdtemp(path.join(tmpdir(), 'ord-project-export-'));
    try {
      let beatmapSet: string | null = null;
      let beatmapSetFile: { bytes: number; sha256: string } | null = null;
      if (pack.beatmapSet) {
        const md5 = await this.#md5Of(key, stored.meta);
        const set =
          md5 === null ? undefined : setWith(await this.#options.library.listBeatmapSets(), md5);
        if (set === undefined) {
          notices.push('The beatmap set is not in the library, so it is not in the file.');
        } else {
          beatmapSet = path.join(scratch, 'beatmapset.osz');
          await this.#writeBeatmapSet(set, beatmapSet);
          beatmapSetFile = await hashFile(beatmapSet);
        }
      }
      const archive: ProjectArchive = {
        format: PROJECT_ARCHIVE_FORMAT,
        version: PROJECT_ARCHIVE_VERSION,
        createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        appVersion: this.#options.appVersion,
        key,
        meta: stored.meta,
        project: stored.project,
        assets: archived,
        replay: replay === null ? null : { bytes: replay.bytes, sha256: replay.sha256 },
        beatmapSet: beatmapSetFile,
      };
      await writeProjectArchive(file, archive, {
        asset: (asset) => assets.files.file(asset),
        replay: replay?.file ?? null,
        beatmapSet,
      });
      return {
        fileName: path.basename(file),
        assets: { packed: plan.packed.size, named: plan.named.size },
        replay: replay !== null,
        beatmapSet: beatmapSetFile !== null,
        notices,
      };
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /** Where the beatmap of a project with `md5` is: among everything the library lists. */
  async #beatmapState(md5: string | null, included: boolean): Promise<ProjectBeatmapState> {
    if (md5 !== null && setWith(await this.#options.library.listBeatmapSets(), md5) !== undefined) {
      return 'in-library';
    }
    return included ? 'included' : 'missing';
  }

  async #summaryOf(key: string): Promise<ProjectSummary | null> {
    const id = projectIdOf(key);
    return (await this.#options.store.list()).find((entry) => entry.id === id) ?? null;
  }

  /** What the `.ordproject` file `file` holds; writes nothing. */
  async previewImport(file: string): Promise<ProjectImportPreview> {
    const archive = await readProjectArchive(file);
    const md5 = await this.#md5Of(archive.key, archive.meta);
    const replayListed =
      archive.key.startsWith('replay:') &&
      replayWith(await this.#options.library.listReplays(), keyPart(archive.key)) !== undefined;
    const packed = archive.assets.filter((asset) => asset.packed).length;
    return {
      fileName: path.basename(file),
      bytes: (await stat(file)).size,
      // Taken after the read, so that it is the hash of what was read.
      sha256: (await hashFile(file)).sha256,
      key: archive.key,
      meta: archive.meta,
      existing: await this.#summaryOf(archive.key),
      assets: { total: archive.assets.length, packed, named: archive.assets.length - packed },
      replay: !archive.key.startsWith('replay:')
        ? 'none'
        : archive.replay !== null
          ? 'included'
          : replayListed
            ? 'in-library'
            : 'missing',
      beatmap: await this.#beatmapState(md5, archive.beatmapSet !== null),
    };
  }

  /** A key for a copy of the project `key`: the first suffix no project of the library has. */
  async #copyKey(key: string): Promise<string> {
    const taken = new Set(
      (await this.#options.store.list()).flatMap((entry) =>
        entry.key === null ? [] : [entry.key],
      ),
    );
    for (let n = 2; n < 1000; n++) {
      const candidate = `${baseKey(key)}~${n}`;
      if (!taken.has(candidate)) return candidate;
    }
    throw new OrdError('BAD_REQUEST', 'There are too many copies of this project already.');
  }

  /**
   * Reads and checks `file` again, then writes what it holds. BAD_REQUEST, writing nothing, when
   * the file's SHA-256 is no longer `sha256` (the one its preview gave).
   */
  async import(
    file: string,
    sha256: string,
    onExisting: 'replace' | 'copy',
  ): Promise<ProjectImportResult> {
    const { assets, library, store } = this.#options;
    const scratch = await mkdtemp(path.join(tmpdir(), 'ord-project-import-'));
    const replayFile = path.join(scratch, 'replay.osr');
    const beatmapSetFile = path.join(scratch, 'beatmapset.osz');
    try {
      // The files are added and the project written in one turn of the asset folder, so that
      // no removal of unused files comes between.
      return await assets.exclusive(async () => {
        const adding = await assets.begin();
        let archive: ProjectArchive;
        try {
          archive = await readProjectArchive(file, {
            asset: (asset) => adding.target(asset),
            replay: replayFile,
            beatmapSet: beatmapSetFile,
          });
          if ((await hashFile(file)).sha256 !== sha256) {
            throw new OrdError(
              'BAD_REQUEST',
              'That project file changed after it was previewed; import it again.',
            );
          }
          await adding.keep();
        } catch (error) {
          await adding.drop();
          throw error;
        }
        const notices: string[] = [];
        const changed = new Set<LibraryKind>();
        const importFile = async (from: string, what: string, kind: LibraryKind): Promise<void> => {
          const [result] = await library.importPaths([from]);
          if (result?.ok === true) {
            if (result.change !== 'unchanged') changed.add(kind);
          } else {
            notices.push(
              `The ${what} in the file could not be imported (${result?.error.message ?? 'unknown problem'}).`,
            );
          }
        };
        if (archive.replay !== null) await importFile(replayFile, 'replay', 'replays');
        const md5 = await this.#md5Of(archive.key, archive.meta);
        if (archive.beatmapSet !== null) {
          // Only a beatmap the library lacks is imported: the one it has is the user's.
          const have = md5 !== null && setWith(await library.listBeatmapSets(), md5) !== undefined;
          if (!have) await importFile(beatmapSetFile, 'beatmap set', 'songs');
        }
        const existing = await this.#summaryOf(archive.key);
        const copied = existing !== null && onExisting === 'copy';
        const key = copied ? await this.#copyKey(archive.key) : archive.key;
        const meta = copied
          ? { ...archive.meta, title: copyTitle(archive.meta.title, parseProjectKey(key)?.copy) }
          : archive.meta;
        await store.save(key, meta, archive.project);
        this.#options.onChange();
        const packed = archive.assets.filter((asset) => asset.packed).length;
        return {
          key,
          replaced: existing !== null && !copied,
          copied,
          beatmap: await this.#beatmapState(md5, false),
          assets: { added: packed, missing: archive.assets.length - packed },
          changed: [...changed],
          notices,
        };
      });
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
