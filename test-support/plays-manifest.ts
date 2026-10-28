/**
 * The plays of the pp manifest (`pp/plays.manifest.json` in the local data folder): real replays
 * the engine reproduces exactly, with osu-tools' pp of each. Read by the pp tests and by the
 * end-to-end checks of exported real replays.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { LOCAL_DIR, LOCAL_FILES, localPath } from './local-data.ts';

export interface PartialPlayCase {
  /** Objects judged at the snapshot (the last snapshot with that many). */
  objects: number;
  /** osu-tools' `simulate` on the beatmap cut after `objects` objects, with that snapshot's counts. */
  pp: number;
}

export interface PlayCase {
  /**
   * Relative to the local data folder, or to the stable folder after `stable:` (the replays of
   * failed plays that stable exported to its Replays folder); see {@link playReplayPath}.
   */
  replayFile: string;
  /** Relative to the stable Songs folder ({@link stableSongsFolder}). */
  osuPath: string;
  client: 'stable' | 'lazer';
  mods: string;
  pp: number;
  /**
   * The play failed: osu-tools computed it on the beatmap cut after the objects judged (those
   * due during the fail animation included), as `pp.play` computes a failed play.
   */
  failed?: boolean;
  partial: PartialPlayCase[];
}

export interface PlaysManifest {
  calculatorVersion: string;
  cases: PlayCase[];
}

/** Reads the manifest (`LOCAL_FILES.ppPlaysManifest`; the suite checks it exists). */
export async function readPlaysManifest(): Promise<PlaysManifest> {
  const file = localPath(LOCAL_FILES.ppPlaysManifest);
  return JSON.parse(await readFile(file, 'utf8')) as PlaysManifest;
}

/** The replay file of a case's `replayFile`. */
export function playReplayPath(replayFile: string): string {
  const stable = /^stable:(.*)$/.exec(replayFile);
  return stable
    ? path.join(localPath(LOCAL_FILES.stableInstall), ...stable[1]!.split('/'))
    : path.join(LOCAL_DIR, replayFile);
}

/** The stable Songs folder the cases' `osuPath`s are relative to. */
export function stableSongsFolder(): string {
  return path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
}
