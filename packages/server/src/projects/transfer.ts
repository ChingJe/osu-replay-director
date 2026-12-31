/**
 * Taking a project to another computer: writing a project as a `.ordproject` file and importing
 * one (see core's `project/archive.ts` for what the file holds).
 *
 * Exporting packs the project, its asset files and, when asked, its replays, beatmap set and
 * website data, all read from the library and the osu! folders; nothing is written but the file.
 *
 * Importing is two steps, as for a layout preset file: a preview that reads and checks the whole
 * file and writes nothing, and the import, which reads and checks it again, refuses it if it is no
 * longer the file previewed (by its SHA-256), and only then writes: the website pictures, the
 * asset files (in one turn of the asset folder, so that no removal of unused files comes between)
 * and the project, then the replays and the beatmap set (through the importer's own checks). A
 * project that cannot be written takes the asset files added for it with it. The beatmap is
 * otherwise looked for by its MD5 among all the library lists, osu! folders included.
 */

import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_LIMITS,
  PROJECT_ARCHIVE_PAIR_VERSION,
  PROJECT_ARCHIVE_VERSION,
  PROJECT_FILE_EXTENSION,
  archivedReplays,
  assetKeysIn,
  findByHash,
  isSafeSegment,
  freeVersionName,
  madeByNewer,
  newProjectId,
  ordUrl,
  planPacking,
  replayHashOf,
  versionNames,
  replayUrl,
} from '@ord/core';
import type {
  BeatmapSetInfo,
  KeptWebsite,
  LibraryKind,
  LayoutPresetAsset,
  ProjectArchive,
  ProjectBeatmapState,
  ProjectExportPlan,
  ProjectExportResult,
  ProjectMeta,
  ProjectPack,
  ProjectPlay,
  ProjectImportPreview,
  ProjectImportResult,
  ProjectReplayNamed,
  ReplayHeader,
  ReplayPlay,
} from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { OrdError } from '../errors.ts';
import type { LibraryService } from '../library/library.ts';
import { hashFile } from '../fs/file-hash.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { reserveNumberedFile } from '../fs/numbered-name.ts';
import { describeReplay } from '../model/replays.ts';
import { ZipStream, createArchiveFile, removeFailedWrite } from '../fs/zip.ts';
import { NO_TARGETS, readProjectArchive, writeProjectArchive } from './archive.ts';
import { checkedId } from './checks.ts';
import { usesOf } from './uses.ts';
import {
  hasUnreadableWebsiteData,
  keptPictureFiles,
  namedPictures,
  picturesSize,
  websiteDataOf,
  websitePlan,
  withoutWebsiteData,
} from './website-archive.ts';
import type { PictureFile } from './website-archive.ts';
import type { WebsitePictures } from './website-pictures.ts';
import type { ProjectStore } from './store.ts';

export interface ProjectTransferOptions {
  store: ProjectStore;
  assets: AssetLibrary;
  websitePictures: Pick<WebsitePictures, 'add' | 'bytes'>;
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

/** The difficulty with `md5` among the library's sets; the set that lists it first. */
function setWith(sets: readonly BeatmapSetInfo[], md5: string): BeatmapSetInfo | undefined {
  return sets.find((set) => set.difficulties.some((difficulty) => difficulty.md5 === md5));
}

/** The replays the project was made for, the first play's first; none for Auto. */
function replayPlays(meta: Pick<ProjectMeta, 'plays'>): ReplayPlay[] {
  return meta.plays.filter((play): play is ReplayPlay => play.kind === 'replay');
}

function named(
  meta: Pick<ProjectMeta, 'players'>,
  index: number,
  hash: string,
  replay: NonNullable<ProjectReplayNamed['replay']> | undefined,
): ProjectReplayNamed {
  let facts: ProjectReplayNamed['replay'] = null;
  if (replay !== undefined) {
    const { playerName, mods, client, counts, accuracy, timestamp } = replay;
    facts = {
      playerName,
      mods,
      client,
      counts,
      timestamp,
      ...(accuracy === undefined ? {} : { accuracy }),
    };
  }
  return { hash, player: meta.players?.[index] ?? '', replay: facts };
}

export class ProjectTransfer {
  readonly #options: ProjectTransferOptions;

  constructor(options: ProjectTransferOptions) {
    this.#options = options;
  }

  /** The beatmap's MD5 the project was made for: from its facts, else from its replay. */
  async #md5Of(play: ProjectPlay, meta: Pick<ProjectMeta, 'beatmapMd5'>): Promise<string | null> {
    if (play.kind === 'auto') return play.md5;
    if (meta.beatmapMd5 !== null) return meta.beatmapMd5;
    const replay = findByHash(await this.#options.library.listReplays(), play.hash);
    return replay?.beatmapMd5 ?? null;
  }

  /** The file of the replay `hash`: where it is, and what it holds; null when not found. */
  async #replayFile(hash: string): Promise<{ file: string; bytes: number; sha256: string } | null> {
    const replay = findByHash(await this.#options.library.listReplays(), hash);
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
        // A file that no longer holds that replay would be refused where it is imported.
        if (replayHashOf(held.sha256) !== hash) continue;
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
    const handle = await createArchiveFile(target);
    try {
      const zip = new ZipStream(handle);
      for (const entry of files) await zip.addStoredFile(entry.name, entry.file);
      await zip.finish();
      // Closing writes what is still buffered, so a full drive can show only here.
      await handle.close();
    } catch (error) {
      await handle.close().catch(() => {});
      await removeFailedWrite(target, this.#options.warn);
      throw filesystemFailure(error, 'the file was not written', 'write') ?? error;
    }
  }

  /**
   * The stored project `id` without its website data, its first play, the asset files it names that
   * the library has, and that data (`website`, with the project that keeps it) when it can be
   * read; `notices` says so when it cannot.
   */
  async #forExport(id: string) {
    const { store, assets } = this.#options;
    const stored = await store.get(checkedId(id), true);
    if (stored.status === 'missing') {
      throw new OrdError('NOT_FOUND', 'That project is not there.');
    }
    if (stored.status === 'newer') {
      throw new OrdError('BAD_REQUEST', madeByNewer('This project'));
    }
    if (stored.status !== 'ok') {
      throw new OrdError(
        'BAD_REQUEST',
        'That project file cannot be read, so it cannot be exported.',
      );
    }
    const play = stored.meta.plays[0]!;
    const shared = { ...stored, project: withoutWebsiteData(stored.project) };
    // The files of the asset folder the project names (the hashes written anywhere in it).
    const named = new Set(assetKeysIn(JSON.stringify(shared.project)));
    const present = (await assets.list()).filter((asset) => named.has(asset.sha256));
    const kept = websiteDataOf(stored.project);
    const website = kept === null ? null : { kept, project: stored.project };
    const notices = hasUnreadableWebsiteData(stored.project)
      ? ['The website data the project keeps could not be read, so it is not in the file.']
      : [];
    return { play, stored: shared, present, website, notices };
  }

  /**
   * The project and pictures a file takes when the data is chosen; refused when the pictures
   * are more than it may hold. What the library no longer has is told in `notices`.
   */
  async #websiteToPack(
    website: { kept: KeptWebsite; project: unknown },
    notices: string[],
  ): Promise<{ project: unknown; pictures: PictureFile[] }> {
    const { found, pixels, lost } = await keptPictureFiles(
      website.kept,
      this.#options.websitePictures,
    );
    if (picturesSize(found) > PROJECT_ARCHIVE_LIMITS.websiteBytes) {
      throw new OrdError(
        'BAD_REQUEST',
        'The website pictures are larger than a project file may hold; export without the website data.',
      );
    }
    if (pixels > PROJECT_ARCHIVE_LIMITS.websitePixels) {
      throw new OrdError(
        'BAD_REQUEST',
        'The website pictures have more pixels than a project file may hold; export without the website data.',
      );
    }
    if (lost > 0) {
      notices.push('Some website pictures could not be read, so they are not in the file.');
    }
    return { project: website.project, pictures: found };
  }

  /** What project `id` can take along, with sizes and where each file is used. */
  async exportPlan(id: string): Promise<ProjectExportPlan> {
    const { play, stored, present, website } = await this.#forExport(id);
    const listed = await this.#options.library.listReplays();
    const replays = await Promise.all(
      replayPlays(stored.meta).map(async ({ hash }, index) => ({
        ...named(stored.meta, index, hash, findByHash(listed, hash)),
        bytes: (await this.#replayFile(hash))?.bytes ?? null,
      })),
    );
    const md5 = await this.#md5Of(play, stored.meta);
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
      replays,
      beatmapSet,
      website:
        website === null ? null : await websitePlan(website.kept, this.#options.websitePictures),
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
    const { play, stored, present, website, notices } = await this.#forExport(id);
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
    const plays = replayPlays(stored.meta);
    if (pack.replays.some((hash) => !plays.some((of) => of.hash === hash))) {
      throw new OrdError('BAD_REQUEST', 'A replay to pack is not one the project uses.');
    }
    const replays: { file: string; bytes: number; sha256: string }[] = [];
    for (const [index, { hash }] of plays.entries()) {
      if (!pack.replays.includes(hash)) continue;
      const found = await this.#replayFile(hash);
      if (found !== null) replays.push(found);
      else {
        const whose = plays.length > 1 ? ` of ${stored.meta.players![index]!}` : '';
        notices.push(`The replay${whose} could not be read, so it is not in the file.`);
      }
    }
    const taken =
      pack.website && website !== null
        ? await this.#websiteToPack(website, notices)
        : { project: stored.project, pictures: [] };
    const files = new Map(taken.pictures.map((picture) => [picture.sha256, picture.file]));
    const scratch = await mkdtemp(path.join(tmpdir(), 'ord-project-export-'));
    try {
      let beatmapSet: string | null = null;
      let beatmapSetFile: { bytes: number; sha256: string } | null = null;
      if (pack.beatmapSet) {
        const md5 = await this.#md5Of(play, stored.meta);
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
      const described = replays.map(({ bytes, sha256 }) => ({ bytes, sha256 }));
      const archive = {
        format: PROJECT_ARCHIVE_FORMAT,
        // The version of the project the file holds: one nobody opened since 0.2.2 is still version 1.
        version:
          stored.version === PROJECT_ARCHIVE_PAIR_VERSION
            ? PROJECT_ARCHIVE_PAIR_VERSION
            : stored.version === 1
              ? 1
              : PROJECT_ARCHIVE_VERSION,
        createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        appVersion: this.#options.appVersion,
        meta: stored.meta,
        project: taken.project,
        assets: archived,
        ...(stored.version === PROJECT_ARCHIVE_PAIR_VERSION
          ? { replays: described }
          : { replay: described[0] ?? null }),
        beatmapSet: beatmapSetFile,
        ...(taken.pictures.length === 0
          ? {}
          : {
              website: taken.pictures.map(({ sha256, type, bytes }) => ({ sha256, type, bytes })),
            }),
      } as ProjectArchive;
      await writeProjectArchive(file, archive, {
        asset: (asset) => assets.files.file(asset),
        replay: ({ sha256 }) => replays.find((of) => of.sha256 === sha256)!.file,
        beatmapSet,
        website: (picture) => files.get(picture.sha256)!,
        warn: this.#options.warn,
      });
      return {
        fileName: path.basename(file),
        assets: { packed: plan.packed.size, named: plan.named.size },
        replays: replays.length,
        beatmapSet: beatmapSetFile !== null,
        notices,
      };
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /**
   * Writes the project `id` into `folder` as the first free of `name.ordproject`,
   * `name (2).ordproject`, …: a file that is there is never replaced.
   */
  async exportInto(
    id: string,
    pack: ProjectPack,
    folder: string,
    name: string,
  ): Promise<ProjectExportResult> {
    let file: string;
    try {
      file = await reserveNumberedFile(folder, name, PROJECT_FILE_EXTENSION);
    } catch (error) {
      throw filesystemFailure(error, 'the file was not written', 'write') ?? error;
    }
    try {
      return await this.exportFile(id, pack, file);
    } catch (error) {
      await removeFailedWrite(file, this.#options.warn);
      throw error;
    }
  }

  /**
   * Stores `project` as a new version of its play, under the next free name. The name is chosen
   * before the store checks it in its turn, so a version made in between takes it first: the
   * name is chosen again, a few times, before the refusal is told.
   */
  async #addVersion(
    meta: ProjectMeta,
    project: unknown,
    version: ProjectArchive['version'],
  ): Promise<{ id: string; name: string }> {
    const { store } = this.#options;
    const play = meta.plays[0]!;
    for (let attempt = 1; ; attempt++) {
      const id = newProjectId();
      const name = freeVersionName(meta.name, versionNames(await store.list(), play));
      try {
        await store.save(
          id,
          { ...meta, name, createdAt: Date.now() },
          project,
          true,
          false,
          version,
        );
        return { id, name };
      } catch (error) {
        if (!(error instanceof OrdError) || error.code !== 'CONFLICT' || attempt >= 5) throw error;
      }
    }
  }

  /** Where the beatmap of a project with `md5` is: among everything the library lists. */
  async #beatmapState(md5: string | null, included: boolean): Promise<ProjectBeatmapState> {
    if (md5 !== null && setWith(await this.#options.library.listBeatmapSets(), md5) !== undefined) {
      return 'in-library';
    }
    return included ? 'included' : 'missing';
  }

  /** The replays of an archive as the preview tells them; `headers` are those read from its files. */
  async #replayStates(
    archive: ProjectArchive,
    headers: ReadonlyMap<string, ReplayHeader>,
  ): Promise<ProjectImportPreview['replays']> {
    const listed = await this.#options.library.listReplays();
    const pair = archive.version === PROJECT_ARCHIVE_PAIR_VERSION;
    const packed = new Set(archivedReplays(archive).map(({ file }) => replayHashOf(file.sha256)));
    return replayPlays(archive.meta).map(({ hash }, index) => {
      const info = findByHash(listed, hash);
      const header = headers.get(hash);
      const inFile = pair ? packed.has(hash) : packed.size > 0;
      // A project of two says of each replay whether it is new here.
      const state =
        inFile && !(pair && info !== undefined)
          ? 'included'
          : info !== undefined
            ? 'in-library'
            : 'missing';
      const facts = info ?? (header === undefined ? undefined : describeReplay(header, ''));
      return { ...named(archive.meta, index, hash, facts), state };
    });
  }

  /** What the `.ordproject` file `file` holds; writes nothing. */
  async previewImport(file: string): Promise<ProjectImportPreview> {
    const headers = new Map<string, ReplayHeader>();
    const archive = await readProjectArchive(
      file,
      {
        ...NO_TARGETS,
        replayRead: ({ sha256 }, header) => headers.set(replayHashOf(sha256), header),
      },
      this.#options.assets.media,
    );
    const play = archive.meta.plays[0]!;
    const md5 = await this.#md5Of(play, archive.meta);
    const packed = archive.assets.filter((asset) => asset.packed).length;
    return {
      fileName: path.basename(file),
      bytes: (await stat(file)).size,
      // Taken after the read, so that it is the hash of what was read.
      sha256: (await hashFile(file)).sha256,
      meta: archive.meta,
      versions: versionNames(await this.#options.store.list(), play).length,
      assets: { total: archive.assets.length, packed, named: archive.assets.length - packed },
      replays: await this.#replayStates(archive, headers),
      beatmap: await this.#beatmapState(md5, archive.beatmapSet !== null),
    };
  }

  /**
   * Reads and checks `file` again, then writes what it holds, as a new version of its play (its
   * name is the file's, or the next free one when the play has a version of that name).
   * BAD_REQUEST, writing nothing, when the file's SHA-256 is no longer `sha256` (the one its
   * preview gave).
   */
  async import(file: string, sha256: string): Promise<ProjectImportResult> {
    const { assets, library } = this.#options;
    const scratch = await mkdtemp(path.join(tmpdir(), 'ord-project-import-'));
    const beatmapSetFile = path.join(scratch, 'beatmapset.osz');
    try {
      // Both replays of a project of two are imported under the one name a file of one has.
      const second = path.join(scratch, 'second');
      await mkdir(second);
      const places = [scratch, second].map((folder) => path.join(folder, 'replay.osr'));
      const replayFiles: { hash: string; file: string }[] = [];
      // The files are added and the project written in one turn of the asset folder, so that
      // no removal of unused files comes between.
      return await assets.exclusive(async () => {
        const adding = await assets.begin();
        let archive: ProjectArchive;
        let version: { id: string; name: string } | undefined;
        const pictures: PictureFile[] = [];
        try {
          archive = await readProjectArchive(
            file,
            {
              asset: (asset) => adding.target(asset),
              replay: ({ sha256: held }) => {
                const place = places[replayFiles.length]!;
                replayFiles.push({ hash: replayHashOf(held), file: place });
                return place;
              },
              beatmapSet: beatmapSetFile,
              website: (picture) => {
                const place = path.join(scratch, picture.sha256);
                pictures.push({ ...picture, file: place });
                return place;
              },
            },
            assets.media,
          );
          if ((await hashFile(file)).sha256 !== sha256) {
            throw new OrdError(
              'BAD_REQUEST',
              'That project file changed after it was previewed; import it again.',
            );
          }
          // The asset folder's turn is held here: nothing may take it while holding the pictures'.
          await this.#options.websitePictures.add(
            namedPictures(archive.project, pictures),
            async () => {
              await adding.keep();
              // A project of an earlier format is kept as it came: the page upgrades it when it
              // first opens it, with the styles, accent and Auto settings only the page knows.
              version = await this.#addVersion(archive.meta, archive.project, archive.version);
            },
          );
        } catch (error) {
          await adding.takeBack();
          await adding.drop();
          throw error;
        }
        const notices: string[] = [];
        const changed = new Set<LibraryKind>();
        const importFile = async (from: string, what: string, kind: LibraryKind): Promise<void> => {
          // The user did not name the set, so it must not replace one of theirs.
          const [result] = await library.importPaths([from], { videos: true, ownName: true });
          if (result?.ok === true) {
            if (result.change !== 'unchanged') changed.add(kind);
          } else {
            notices.push(
              `The ${what} in the file could not be imported (${result?.error.message ?? 'unknown problem'}).`,
            );
          }
        };
        const plays = replayPlays(archive.meta);
        for (const { hash, file: from } of replayFiles) {
          const index = plays.findIndex((play) => play.hash === hash);
          const whose = plays.length > 1 ? ` of ${archive.meta.players![index]!}` : '';
          await importFile(from, `replay${whose}`, 'replays');
        }
        const md5 = await this.#md5Of(archive.meta.plays[0]!, archive.meta);
        if (archive.beatmapSet !== null) {
          // Only a beatmap the library lacks is imported: the one it has is the user's.
          const have = md5 !== null && setWith(await library.listBeatmapSets(), md5) !== undefined;
          if (!have) await importFile(beatmapSetFile, 'beatmap set', 'songs');
        }
        this.#options.onChange();
        const packed = archive.assets.filter((asset) => asset.packed).length;
        return {
          ...version!,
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
