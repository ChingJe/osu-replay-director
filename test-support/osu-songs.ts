/**
 * The beatmaps of the local osu! stable installation (only read), found by
 * MD5 through `osu-paths.json` in the local data folder.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildBeatmapIndex } from './beatmap-index.ts';

/** Beatmap paths by MD5 in the Songs folder of the stable installation `osuPathsFile` names. */
export function stableBeatmapIndex(osuPathsFile: string): Map<string, string> {
  const paths = JSON.parse(readFileSync(osuPathsFile, 'utf8')) as { stable: string };
  return buildBeatmapIndex(path.join(paths.stable, 'Songs'));
}
