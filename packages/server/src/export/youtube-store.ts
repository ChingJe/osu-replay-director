/** The thumbnail and the text of the exports in the queue, kept beside its file until the video is there. */

import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { YOUTUBE_FILE_EXTENSIONS, youtubeExtensions } from '@ord/core';
import type { YoutubeFiles, YoutubeFilesKept } from '@ord/core';
import { filesystemFailure } from '../fs/failures.ts';
import type { OutputFile } from './output-file.ts';
import type { QueueEntry } from './queue-store.ts';

function notSaved(error: unknown, kept: YoutubeFilesKept): string {
  const both = kept === 'both';
  const known =
    // The video is in its folder already: what is missing is this store's own copy.
    (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? null
      : filesystemFailure(
          error,
          both ? 'the thumbnail and the text were not saved' : 'the text was not saved',
          'write',
          { place: 'The folder for videos' },
        );
  const what = both ? 'The thumbnail and the text' : 'The text';
  return known?.message ?? `${what} could not be saved beside the video.`;
}

export class YoutubeStore {
  readonly #folder: string;

  constructor(queueFile: string) {
    this.#folder = path.join(path.dirname(queueFile), 'export-youtube');
  }

  async keep(id: string, { png, text }: YoutubeFiles): Promise<void> {
    await mkdir(this.#folder, { recursive: true });
    if (png !== null) await writeFile(this.#file(id, YOUTUBE_FILE_EXTENSIONS.png), png);
    await writeFile(this.#file(id, YOUTUBE_FILE_EXTENSIONS.text), text);
  }

  #file(id: string, extension: string): string {
    return path.join(this.#folder, id + extension);
  }

  /** Resolves to what the user is told of the files. */
  async putBeside(
    { item, youtubeWarning }: QueueEntry,
    output: OutputFile,
    failed: (error: unknown) => void,
  ): Promise<string[]> {
    const kept = item.youtubeFiles;
    if (kept !== undefined) {
      try {
        await output.putBeside(
          youtubeExtensions(kept).map((extension) => ({
            extension,
            file: this.#file(item.id, extension),
          })),
        );
      } catch (error) {
        delete item.youtubeFiles;
        failed(error);
        return [notSaved(error, kept)];
      }
    }
    return youtubeWarning === undefined ? [] : [youtubeWarning];
  }

  async drop(unneeded: (id: string) => boolean): Promise<void> {
    const names = await readdir(this.#folder).catch(() => []);
    for (const name of names) {
      if (!unneeded(path.parse(name).name)) continue;
      await rm(path.join(this.#folder, name), { force: true }).catch(() => {});
    }
  }
}
