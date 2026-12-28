import { findByHash } from '@ord/core';
import type { ProjectMeta } from '@ord/core';
import { call } from '../ipc.ts';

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
  return missing < 0
    ? null
    : `This project uses a replay by ${players[missing]} that is not in the library. Import it, then open the project again.`;
}

export async function missingReplay(meta: ProjectMeta): Promise<string | null> {
  if (meta.players === undefined) return null;
  const replays = await call('library.listReplays', {});
  return missingReplayOf(meta, (hash) => findByHash(replays, hash) !== undefined);
}
