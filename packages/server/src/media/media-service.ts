/**
 * What the page asks about media files: what importing a file the user chose would do (`inspect`:
 * the file's structure read by the worker, judged against the user's ffmpeg and settings, with the
 * free space of the library's disk, whether the library already links the same file, and whether
 * another program is still writing it), and how the files of the library are now (`status`: a
 * linked file is where it was, is not there, or is not the file that was linked). Nothing here
 * writes anything: the files asked about are only read.
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';
import {
  LAYOUT_PRESET_FILE_EXTENSION,
  PROJECT_FILE_EXTENSION,
  isLinkKey,
  judgeMedia,
} from '@ord/core';
import type { MediaInspection, MediaJudgePrefs, MediaJudgement, MediaStatus } from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import type { FfmpegService } from '../ffmpeg/detect.ts';
import { OrdError } from '../errors.ts';
import { freeSpace } from '../fs/free-space.ts';
import { judgingFfmpeg } from './inspector.ts';
import type { MediaInspector } from './inspector.ts';
import { fingerprintOf, isStillWriting, realpathNative } from './link-registry.ts';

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
}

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

  constructor(options: MediaServiceOptions) {
    this.#options = options;
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }

  /** What importing the file at `file`, which `token` names, would do (see the module's notes). */
  async inspect(file: string, token: string, prefs: MediaJudgePrefs): Promise<MediaInspection> {
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    const { inspector, ffmpeg, assets } = this.#options;
    const [found, tools] = await Promise.all([inspector.inspect(file), ffmpeg.status()]);
    const judged = judgeMedia(found.facts, {
      ffmpeg: judgingFfmpeg(tools),
      bytes: found.bytes,
      local: true,
      prefs: {
        linkAboveBytes: prefs.linkAboveBytes,
        sounds: prefs.sounds,
        quality: prefs.quality,
      },
      pageUnsupported: { video: false, sounds: [] },
      convertPixelsPerSecond: prefs.convertSpeed,
    });
    const library =
      found.facts.kind === 'unknown'
        ? (LIBRARY_EXTENSIONS[path.extname(file).toLowerCase()] ?? null)
        : null;
    const stillWriting = isStillWriting(info.mtimeMs, this.#now());
    let existing: string | null = null;
    if (judged.linkable && !stillWriting) {
      try {
        const print = await fingerprintOf(file);
        existing = await assets.links.existingLink(await realpathNative(file), print);
      } catch {
        // A file that cannot be read now is found out when it is imported.
      }
    }
    const linkable = judged.linkable && !stillWriting;
    return {
      ...judged,
      token,
      name: path.basename(file),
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

  /** The state of the files `keys`; a file the library holds is always `ok`. */
  async status(keys: readonly string[]): Promise<MediaStatus[]> {
    const result: MediaStatus[] = [];
    for (const key of keys) {
      if (!isLinkKey(key)) {
        result.push({ key, state: 'ok', note: null, displayPath: null, indexed: true });
        continue;
      }
      const look = await this.#options.assets.links.look(key);
      result.push({
        key,
        state: look.state,
        note: look.note,
        displayPath: look.displayPath === '' ? null : look.displayPath,
        indexed: await this.#options.indexed(key),
      });
    }
    return result;
  }
}
