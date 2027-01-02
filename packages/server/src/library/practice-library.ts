// Fills the library of a new practice from the sample data shipped with the application: the
// beatmap sets, the replays, the looked-up player and the pictures.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkOsuUser } from '@ord/core';
import type { OsuUser } from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { OrdError } from '../errors.ts';
import { ZipStream, createArchiveFile } from '../fs/zip.ts';
import type { ApiCache } from '../osu-api/cache.ts';
import { pictureFileName } from '../osu-api/pictures.ts';
import type { LibraryService } from './library.ts';

export interface PracticeTargets {
  library: LibraryService;
  apiCache: ApiCache;
  assets: AssetLibrary;
  picturesFolder: string;
  scratch: string;
}

async function sorted(folder: string): Promise<string[]> {
  return (await readdir(folder)).sort();
}

async function packSet(folder: string, archive: string): Promise<void> {
  const handle = await createArchiveFile(archive);
  try {
    const zip = new ZipStream(handle);
    for (const name of await sorted(folder)) await zip.addStoredFile(name, path.join(folder, name));
    await zip.finish();
  } finally {
    await handle.close();
  }
}

async function keepPlayer(samples: string, targets: PracticeTargets): Promise<void> {
  const folder = path.join(samples, 'player');
  const user: unknown = JSON.parse(await readFile(path.join(folder, 'player.json'), 'utf-8'));
  checkOsuUser(user, 'player.json');
  const player = user as OsuUser;
  await targets.apiCache.set('user', `id:${player.userId}`, player);
  await targets.apiCache.set('user', `name:${player.username.toLowerCase()}`, player);
  if (player.avatarUrl === null) return;
  const bytes = await readFile(path.join(folder, 'profile.png'));
  const picture = {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    type: 'png' as const,
  };
  await mkdir(targets.picturesFolder, { recursive: true });
  await writeFile(path.join(targets.picturesFolder, pictureFileName(picture)), bytes);
  await targets.apiCache.set('picture', player.avatarUrl, picture);
}

export async function fillPracticeLibrary(
  samples: string,
  targets: PracticeTargets,
): Promise<void> {
  const songs = path.join(samples, 'songs');
  const archives: string[] = [];
  for (const set of await sorted(songs)) {
    const archive = path.join(targets.scratch, `${set}.osz`);
    await packSet(path.join(songs, set), archive);
    archives.push(archive);
  }
  const replays = path.join(samples, 'replays');
  const files = (await sorted(replays)).map((name) => path.join(replays, name));
  for (const result of await targets.library.importPaths([...archives, ...files])) {
    if (!result.ok) {
      throw new OrdError(
        result.error.code,
        `The practice could not be made: ${result.error.message}`,
      );
    }
  }
  await keepPlayer(samples, targets);
  const pictures = path.join(samples, 'pictures');
  for (const name of await sorted(pictures)) {
    await targets.assets.addPng(await readFile(path.join(pictures, name)), name);
  }
}
