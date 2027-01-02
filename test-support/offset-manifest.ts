/** The manifest of real beatmaps with an online offset (`LOCAL_FILES.onlineOffsetManifest`). */
import { readFile } from 'node:fs/promises';
import { LOCAL_FILES, localPath } from './local-data.ts';

export interface OffsetManifest {
  /** Difficulties in stable's Songs folder, with what its `osu!.db` says. */
  readonly stable: readonly {
    readonly folder: string;
    readonly osuFile: string;
    readonly md5: string;
    readonly offsetMs: number;
  }[];
  /** Difficulties of lazer, with what its database says of their set. */
  readonly lazer: readonly { readonly md5: string; readonly offsetMs: number }[];
}

export async function readOffsetManifest(): Promise<OffsetManifest> {
  const file = localPath(LOCAL_FILES.onlineOffsetManifest);
  return JSON.parse(await readFile(file, 'utf8')) as OffsetManifest;
}
