import type { ReplayInfo } from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { exportPlayFacts, loadExportPlay } from '../../export/export-play.ts';
import type { ExportPlay, PlayBeside } from '../../export/export-play.ts';
import { exportSourceOf } from '../../export/export-source.ts';
import { describeError } from '../../messages.ts';
import { PlayLoadError } from '../../playback/load.ts';
import type { PlayTarget } from '../../playback/load.ts';
import { replayInWords } from '../../ui/replay-names.ts';

/** Runs `run`, whose failure is told as one of `replay`. */
export async function aboutReplay<T>(replay: ReplayInfo, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new PlayLoadError(`${replayInWords(replay)}: ${describeError(error)}`, { cause: error });
  }
}

interface ReadFrom {
  readonly target: Pick<PlayTarget, 'setId' | 'filename'>;
  readonly skipIntro: boolean;
}

/**
 * Plays `replay` through without showing it, for what a time line is made of. The skin says
 * nothing of that, and the one of a project may not be readable: it is the default one.
 */
export function readPlay(
  replay: ReplayInfo,
  { target: { setId, filename }, skipIntro }: ReadFrom,
  beside?: PlayBeside,
): Promise<{ played: ExportPlay; facts: PlayFacts }> {
  return aboutReplay(replay, async () => {
    const { look } = DEFAULT_PLAYFIELD_SEED;
    const target = { setId, filename, skinId: look.skinId };
    const source = await exportSourceOf({ target, replay }, replay.timestamp, null);
    const played = await loadExportPlay({ source: { ...source, skipIntro }, look }, beside);
    return { played, facts: exportPlayFacts(played) };
  });
}
