import { findByHash } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import { call } from '../ipc.ts';

/** `who`: `The replay of Player`, with more of it where that is known. */
export const notInLibrary = (who: string): string =>
  `${who} is not in the library. Import it, then open the project again.`;

/**
 * What to tell when a replay of a project with more than one play is not `listed` in the library,
 * by whose it is; null when they all are.
 */
export function missingReplayOf(
  { plays, players }: Pick<ProjectMeta, 'plays' | 'players'>,
  listed: (hash: string) => boolean,
): string | null {
  if (players === undefined) return null;
  const missing = plays.findIndex((play) => play.kind === 'replay' && !listed(play.hash));
  return missing < 0 ? null : notInLibrary(`The replay of ${players[missing]}`);
}

export async function missingReplay(meta: ProjectMeta): Promise<string | null> {
  if (meta.players === undefined) return null;
  const replays = await call('library.listReplays', {});
  return missingReplayOf(meta, (hash) => findByHash(replays, hash) !== undefined);
}
