/**
 * The rule that nothing is ever written into a folder of osu!, stable or lazer, whether its
 * source is on, off or not chosen. Everything that writes to a place the user can name asks
 * {@link OsuFolders} first.
 */

import path from 'node:path';
import { OrdError } from '../errors.ts';
import { allOsuFolders, looksLikeOsu, nodeDetectHost } from './detect.ts';
import type { DetectHost } from './detect.ts';
import { insideAny, overlapsAny, realPathOf } from './folder-overlap.ts';
import {
  LOCAL_SOURCES_FILE,
  defaultLocalSourceSettings,
  readLocalSourceSettings,
} from './settings.ts';

export class OsuFolders {
  readonly #host: DetectHost;
  readonly #found: () => Promise<readonly string[]>;

  /** `found`: the folders of the installations found on the machine, asked each time. */
  constructor(host: DetectHost, found: () => Promise<readonly string[]>) {
    this.#host = host;
    this.#found = found;
  }

  /** Whether the file or folder `target` (it need not exist) is an osu! folder or lies inside one. */
  async contain(target: string): Promise<boolean> {
    return (await insideAny(await this.#found(), target)) || (await this.#insideUnknown(target));
  }

  /** Whether `folder`, to be filled by the application, is or lies inside an osu! folder, or holds one. */
  async overlap(folder: string): Promise<boolean> {
    return (await overlapsAny(await this.#found(), folder)) || (await this.#insideUnknown(folder));
  }

  /** WRITE_FAILED when `target` is an osu! folder or lies inside one. */
  async refuse(target: string): Promise<void> {
    if (!(await this.contain(target))) return;
    throw new OrdError(
      'WRITE_FAILED',
      'Nothing can be saved inside an osu! folder. Choose another folder.',
    );
  }

  /** Whether `target` is in an installation that only its files tell of (a second one, say). */
  async #insideUnknown(target: string): Promise<boolean> {
    let folder = await realPathOf(target).catch(() => path.resolve(target));
    for (;;) {
      if (await looksLikeOsu(this.#host, folder)) return true;
      const parent = path.dirname(folder);
      if (parent === folder) return false;
      folder = parent;
    }
  }
}

/**
 * The rule for a run without the library (the style commands). `settingsDir`, the application's
 * settings folder, is only read. `pathOverrides`: see {@link nodeDetectHost}.
 */
export function osuFoldersOf(settingsDir: string, pathOverrides: boolean): OsuFolders {
  const host = nodeDetectHost({ pathOverrides });
  const file = path.join(settingsDir, LOCAL_SOURCES_FILE);
  return new OsuFolders(host, async () => {
    const settings = await readLocalSourceSettings(file).catch(defaultLocalSourceSettings);
    return allOsuFolders(settings, host);
  });
}
