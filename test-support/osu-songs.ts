/**
 * The beatmaps of the local osu! stable installation (only read), found by
 * MD5 through `osu-paths.json` in the local data folder.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { osuPathEntry } from './osu-paths.ts';
import { buildBeatmapIndex } from './beatmap-index.ts';

/** Beatmap paths by MD5 in the Songs folder of the stable installation `osuPathsFile` names. */
export function stableBeatmapIndex(
  osuPathsFile: string,
  platform: NodeJS.Platform = process.platform,
): Map<string, string> {
  const stable = osuPathEntry(JSON.parse(readFileSync(osuPathsFile, 'utf8')), 'stable', platform);
  if (stable === undefined)
    throw new Error(`${osuPathsFile} names no stable folder for ${platform}`);
  return buildBeatmapIndex(path.join(stable, 'Songs'));
}
