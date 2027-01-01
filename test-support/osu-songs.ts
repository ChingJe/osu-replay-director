/**
 * The beatmaps of the local osu! stable installation (only read), found by
 * MD5 through `osu-paths.json` in the local data folder.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { osuPathEntry } from './osu-paths.ts';
import { buildBeatmapIndex } from './beatmap-index.ts';

const indexes = new Map<string, ReadonlyMap<string, string>>();

/**
 * Beatmap paths by MD5 in the Songs folder of the stable installation `osuPathsFile` names. Kept
 * after the first call: with thousands of beatmaps a walk of the folder takes half a minute.
 */
export function stableBeatmapIndex(
  osuPathsFile: string,
  platform: NodeJS.Platform = process.platform,
): ReadonlyMap<string, string> {
  const stable = osuPathEntry(JSON.parse(readFileSync(osuPathsFile, 'utf8')), 'stable', platform);
  if (stable === undefined)
    throw new Error(`${osuPathsFile} names no stable folder for ${platform}`);
  const songs = path.join(stable, 'Songs');
  const index = indexes.get(songs) ?? buildBeatmapIndex(songs);
  indexes.set(songs, index);
  return index;
}
