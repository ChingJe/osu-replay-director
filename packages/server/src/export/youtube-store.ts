/** The thumbnail and the text of the exports in the queue, kept beside its file until the video is there. */

import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { YOUTUBE_FILE_EXTENSIONS } from '@ord/core';
import type { YoutubeFiles } from '@ord/core';
import type { BesideFile, OutputFile } from './output-file.ts';
import type { QueueEntry } from './queue-store.ts';

export class YoutubeStore {
  readonly #folder: string;

  constructor(queueFile: string) {
    this.#folder = path.join(path.dirname(queueFile), 'export-youtube');
  }

  async keep(id: string, { png, text }: YoutubeFiles): Promise<void> {
    await mkdir(this.#folder, { recursive: true });
    const [picture, words] = this.of(id);
    await writeFile(picture.file, png);
    await writeFile(words.file, text);
  }

  of(id: string): [picture: BesideFile, words: BesideFile] {
    const { png, text } = YOUTUBE_FILE_EXTENSIONS;
    const kept = (extension: string) => ({
      extension,
      file: path.join(this.#folder, id + extension),
    });
    return [kept(png), kept(text)];
  }

  /** Puts the files of `entry` beside its finished video; resolves to what the user is told of them. */
  async putBeside(
    { item, youtubeWarning }: QueueEntry,
    output: OutputFile,
    failed: (error: unknown) => void,
  ): Promise<string[]> {
    if (item.youtubeFiles === true) {
      try {
        await output.putBeside(this.of(item.id));
      } catch (error) {
        delete item.youtubeFiles;
        failed(error);
        return ['The thumbnail and the text could not be saved beside the video.'];
      }
    }
    return youtubeWarning === undefined ? [] : [youtubeWarning];
  }

  /** Deletes the files of the exports `unneeded` names; never rejects. */
  async drop(unneeded: (id: string) => boolean): Promise<void> {
    const names = await readdir(this.#folder).catch(() => []);
    for (const name of names) {
      if (!unneeded(path.parse(name).name)) continue;
      await rm(path.join(this.#folder, name), { force: true }).catch(() => {});
    }
  }
}
