/**
 * What the page asks about media files: what importing a file the user chose would do (`inspect`:
 * the file's structure read by the worker, judged against the user's ffmpeg and settings, with the
 * free space of the library's disk, whether the library already links the same file, and whether
 * another program is still writing it), and how the files of the library are now (`status`: a
 * linked file is where it was, is not there, or is not the file that was linked). Nothing here
 * writes anything: the files asked about are only read.
 */

import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  LAYOUT_PRESET_FILE_EXTENSION,
  PROJECT_FILE_EXTENSION,
  isLinkKey,
  isLocalSource,
  judgeMedia,
} from '@ord/core';
import type {
  MediaInspection,
  MediaJudgePrefs,
  MediaJudgement,
  MediaStatus,
  RelinkCandidate,
} from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import type { FfmpegService } from '../ffmpeg/detect.ts';
import { OrdError } from '../errors.ts';
import { freeSpace } from '../fs/free-space.ts';
import type { TrashItem } from '../fs/trash.ts';
import { isNetworkPath } from '../fs/local-path.ts';
import { judgingFfmpeg } from './inspector.ts';
import { readableFacts } from './readable-facts.ts';
import type { RunProgram } from '../ffmpeg/detect.ts';
import type { MediaInspector } from './inspector.ts';
import { fingerprintOf, isStillWriting, sameFingerprint } from './link-registry.ts';
import type { LinkRecord } from './link-registry.ts';
import { hasIndex, isSoundOnly, linkTypeOf, readAsItIs } from './link-type.ts';
import { candidatePaths } from './relink-candidates.ts';
import type { CandidateHost } from './relink-candidates.ts';

export interface MediaServiceOptions {
  assets: AssetLibrary;
  inspector: Pick<MediaInspector, 'inspect'>;
  ffmpeg: Pick<FfmpegService, 'status'>;
  /** The library's asset folder (it can move). */
  folder(): string;
  /** Whether the media index of `key` is made. */
  indexed(key: string): Promise<boolean>;
  /** For tests: the free space of the disk of a folder, and the time now. */
  freeSpace?: (folder: string) => Promise<number | null>;
  now?: () => number;
  /** For tests: where the search for a moved file looks. */
  host?: CandidateHost;
  /** The file an `ord://` URL names (null when there is none): how a beatmap set's file is found. */
  resolveFile?: (url: string) => Promise<string | null>;
  /** Notes a file that could not be read, with the detail (the log). */
  warn?: (message: string) => void;
  /** For tests: runs ffmpeg when it is asked to read a file. */
  run?: RunProgram;
}

/** The computer as the search for a moved file sees it. */
const SYSTEM_HOST: CandidateHost = {
  platform: process.platform,
  // A drive that does not answer (a mapped network drive that is gone) is waited for a moment, not for ever.
  exists: (file) =>
    Promise.race([
      stat(file).then(
        (info) => info.isFile(),
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(false), 1500).unref();
      }),
    ]),
  folders: async (folder) => {
    try {
      return (await readdir(folder, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  },
};

/** The files of the library that are not media: what their extension says, for the sentence the panel shows. */
const LIBRARY_EXTENSIONS: Readonly<
  Record<string, { kind: NonNullable<MediaJudgement['libraryKind']>; says: string }>
> = {
  '.osr': { kind: 'replay', says: 'A replay is played from the Library.' },
  '.osz': { kind: 'beatmap', says: 'A beatmap is imported in the Library.' },
  '.osk': { kind: 'skin', says: 'A skin is imported in the Library.' },
  [LAYOUT_PRESET_FILE_EXTENSION]: {
    kind: 'layoutPreset',
    says: 'A layout preset is imported in the Library.',
  },
  [PROJECT_FILE_EXTENSION]: { kind: 'project', says: 'A project is opened from the Library.' },
};

export class MediaService {
  readonly #options: MediaServiceOptions;
  /** The folders the user relinked a file into this session: the others' new places are looked for there too. */
  readonly #relinkedFolders: string[] = [];

  constructor(options: MediaServiceOptions) {
    this.#options = options;
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }

  /**
   * The file of a beatmap set that `url` names (`ord://<source>/songs/<set>/<path>`); never any
   * other file. NOT_FOUND when the set does not have it, BAD_REQUEST for another kind of URL.
   */
  async setFile(url: string): Promise<string> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new OrdError('BAD_REQUEST', 'That is not a file of a beatmap.');
    }
    const kind = parsed.pathname.split('/').filter((part) => part !== '')[0];
    const source = parsed.hostname === 'imported' || isLocalSource(parsed.hostname);
    if (parsed.protocol !== 'ord:' || !source || kind !== 'songs') {
      throw new OrdError('BAD_REQUEST', 'That is not a file of a beatmap.');
    }
    const file = (await this.#options.resolveFile?.(url)) ?? null;
    if (file === null) throw new OrdError('NOT_FOUND', 'The beatmap has no such file.');
    return file;
  }

  /** What importing the file at `file`, which `token` names, would do (see the module's notes). */
  async inspect(file: string, token: string, prefs: MediaJudgePrefs): Promise<MediaInspection> {
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file);
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    if (!info.isFile())
      throw new OrdError('NOT_FOUND', 'A folder is not a picture, video or sound.');
    const { inspector, ffmpeg, assets } = this.#options;
    const [inspected, tools] = await Promise.all([inspector.inspect(file), ffmpeg.status()]);
    const library =
      inspected.facts.kind === 'unknown'
        ? (LIBRARY_EXTENSIONS[path.extname(file).toLowerCase()] ?? null)
        : null;
    // What the application cannot read itself is asked of ffmpeg (the library's own files are not media at all).
    const found = {
      ...inspected,
      facts:
        library === null
          ? await readableFacts(inspected.facts, file, tools, {
              ...(this.#options.warn === undefined ? {} : { warn: this.#options.warn }),
              ...(this.#options.run === undefined ? {} : { run: this.#options.run }),
            })
          : inspected.facts,
    };
    const judged = judgeMedia(found.facts, {
      ffmpeg: judgingFfmpeg(tools),
      bytes: found.bytes,
      local: !isNetworkPath(file),
      prefs: {
        linkMode: prefs.linkMode,
        sounds: prefs.sounds,
        quality: prefs.quality,
      },
      pageUnsupported: { video: false, sounds: [] },
    });
    const stillWriting = isStillWriting(info.mtimeMs, this.#now());
    let existing: string | null = null;
    if (judged.linkable && !stillWriting) {
      try {
        const print = await fingerprintOf(file);
        existing = await assets.links.existingLink(await assets.links.realPath(file), print);
      } catch {
        // A file that cannot be read now is found out when it is imported.
      }
    }
    const linkable = judged.linkable && !stillWriting;
    return {
      ...judged,
      token,
      name: path.basename(file),
      displayPath: file,
      bytes: found.bytes,
      ...(library === null
        ? {}
        : {
            kind: 'library' as const,
            libraryKind: library.kind,
            refusal: `${library.says} It is not imported here.`,
          }),
      linkable,
      stillWriting,
      defaults: { ...judged.defaults, store: linkable ? judged.defaults.store : 'copy' },
      freeBytes: (await (this.#options.freeSpace ?? freeSpace)(this.#options.folder())) ?? 0,
      existing,
    };
  }

  /** The registration of the linked file `key`; NOT_FOUND when it is not linked here. */
  async #record(key: string): Promise<LinkRecord> {
    const record = await this.#options.assets.links.link(key);
    if (record === null) throw new OrdError('NOT_FOUND', 'That file is not linked.');
    return record;
  }

  /** How the file `file` compares with the registered `record`: the same content, or only like it. */
  async #compare(record: LinkRecord, file: string): Promise<RelinkCandidate> {
    let same = false;
    try {
      same = sameFingerprint(await fingerprintOf(file), record);
    } catch {
      // Not readable: it only looks like another file, or is not one.
    }
    return {
      token: '',
      displayPath: file,
      same,
      note: same ? 'This is the same file.' : 'This looks like another file.',
    };
  }

  /**
   * The files that may be the linked file `key` now that it is not where it was linked, each
   * compared with it (`token` is for the caller to fill in): `same` when its size and fingerprint
   * are the registered ones.
   */
  async relinkCandidates(key: string): Promise<{ file: string; candidate: RelinkCandidate }[]> {
    const record = await this.#record(key);
    const places = await candidatePaths(
      record.path,
      this.#relinkedFolders,
      this.#options.host ?? SYSTEM_HOST,
    );
    const found: { file: string; candidate: RelinkCandidate }[] = [];
    for (const file of places) found.push({ file, candidate: await this.#compare(record, file) });
    return found;
  }

  /** The candidate for `file` chosen in the open dialog. */
  async compareChosen(key: string, file: string): Promise<RelinkCandidate> {
    return this.#compare(await this.#record(key), file);
  }

  /**
   * Points the linked file `key` at `file`: it must be a video or sound the application reads as
   * it is, of the same kind as before, and its index is made. The folder is remembered, for the
   * other files that moved with it.
   */
  async relink(key: string, file: string): Promise<MediaStatus> {
    const record = await this.#record(key);
    const { inspector, assets } = this.#options;
    // A link that is as it was linked is not pointed elsewhere: the pages hold what they read of it.
    if ((await assets.links.look(key)).state === 'ok') {
      throw new OrdError(
        'BAD_REQUEST',
        'The original is there as it was linked; nothing to relink.',
      );
    }
    if (isNetworkPath(file)) {
      throw new OrdError(
        'BAD_REQUEST',
        'Files on a network share cannot be linked; copy the file instead.',
      );
    }
    const { facts, bytes } = await inspector.inspect(file);
    const type = linkTypeOf(facts);
    if (type === null || !readAsItIs(facts, bytes)) {
      throw new OrdError(
        'UNSUPPORTED_TYPE',
        'That file has to be converted, so it cannot be linked.',
      );
    }
    // A file that is still being recorded is not linked: it would be changed in seconds.
    if (isStillWriting((await stat(file)).mtimeMs, this.#now())) {
      throw new OrdError('IN_USE', 'This file is still being written.');
    }
    // A video stays a video and a sound a sound (records made before this was kept are told by their kind of file).
    const wasVideo = record.video ?? !isSoundOnly(record.type);
    if (
      (record.video !== undefined || record.type !== 'mkv') &&
      (facts.video !== null) !== wasVideo
    ) {
      throw new OrdError('BAD_REQUEST', 'That is not the same kind of file.');
    }
    // The file must be one that can be indexed before the link is changed: a failure leaves the link as it was.
    if (hasIndex(type)) await assets.media.index(file, key, false);
    await assets.links.relink(key, file, {
      type,
      durationMs: facts.durationMs,
      video: facts.video !== null,
    });
    if (hasIndex(type)) await assets.media.index(file, key, true);
    const folder = path.dirname(file);
    if (!this.#relinkedFolders.includes(folder)) this.#relinkedFolders.push(folder);
    return (await this.status([key]))[0]!;
  }

  /** Takes the changed file at the registered path as the linked file `key`: registered again, its index made again. */
  async acceptChange(key: string): Promise<MediaStatus> {
    const record = await this.#record(key);
    const { inspector, assets } = this.#options;
    const print = await fingerprintOf(record.path);
    if (isStillWriting(print.mtimeMs, this.#now())) {
      throw new OrdError('IN_USE', 'This file is still being written.');
    }
    const { facts, bytes } = await inspector.inspect(record.path);
    const type = linkTypeOf(facts);
    if (type === null || !readAsItIs(facts, bytes)) {
      throw new OrdError(
        'UNSUPPORTED_TYPE',
        'The changed file has to be converted, so it cannot be linked. Relink another file, or import it again.',
      );
    }
    if (hasIndex(type)) await assets.media.index(record.path, key, false);
    await assets.links.acceptChange(key, {
      type,
      durationMs: facts.durationMs,
      video: facts.video !== null,
    });
    if (hasIndex(type)) await assets.media.index(record.path, key, true);
    return (await this.status([key]))[0]!;
  }

  /**
   * Forgets the registration of the linked file `key` (the original is not touched); the copy the
   * library made of it goes to the system's trash through `trash`.
   */
  async removeLink(key: string, trash: TrashItem): Promise<void> {
    await this.#record(key);
    await this.#options.assets.removeLink(key, trash);
  }

  /**
   * The original of the linked file `key`, to copy into the library: BAD_REQUEST when it is not
   * where it was linked (or is not the file linked), or the library holds a copy already.
   */
  async copyableOriginal(key: string): Promise<string> {
    const record = await this.#record(key);
    if (record.copy !== null) {
      throw new OrdError('BAD_REQUEST', 'The library holds a copy of that file already.');
    }
    if ((await this.#options.assets.links.look(key)).state !== 'ok') {
      throw new OrdError(
        'BAD_REQUEST',
        'The original is not there as it was linked, so it cannot be copied.',
      );
    }
    return record.path;
  }

  /** Where the file `key` is, for showing it in the file manager: the original of a link, or the library's file. */
  async locate(key: string): Promise<string> {
    const { assets } = this.#options;
    if (isLinkKey(key)) {
      const record = await this.#record(key);
      const resolved = await assets.resolveLinked(key);
      return resolved.ok ? resolved.file : record.path;
    }
    return assets.files.file(await assets.info(key));
  }

  /** What the linked file `key` holds, as registered (its size and the two ends' hashes); null when it is not registered. */
  async #versionOf(key: string): Promise<string | null> {
    const record = await this.#options.assets.links.link(key);
    return record === null
      ? null
      : `${record.bytes}:${record.head.slice(0, 16)}:${record.tail.slice(0, 16)}`;
  }

  /** The state of the files `keys`; a file the library holds is always `ok`. */
  async status(keys: readonly string[]): Promise<MediaStatus[]> {
    const result: MediaStatus[] = [];
    for (const key of keys) {
      if (!isLinkKey(key)) {
        result.push({
          key,
          state: 'ok',
          note: null,
          displayPath: null,
          indexed: true,
          version: null,
        });
        continue;
      }
      const look = await this.#options.assets.links.look(key);
      // A file the library holds a copy of is read from the copy: it does not need its original.
      const readable = look.state === 'ok' || (await this.#options.assets.resolveLinked(key)).ok;
      result.push({
        key,
        state: readable ? 'ok' : look.state,
        note: readable ? null : look.note,
        displayPath: look.displayPath === '' ? null : look.displayPath,
        indexed: await this.#options.indexed(key),
        version: await this.#versionOf(key),
      });
    }
    return result;
  }
}
