import { playOf } from '@ord/core/edit';
import type { ClipLayer, PlayNumber, ReplayData } from '@ord/core/edit';

export interface SessionTime {
  readonly play: PlayNumber;
  /** Beatmap time, ms. */
  readonly time: number;
}

function readsOf(layer: ClipLayer): readonly Omit<ReplayData, 'kind'>[] {
  if (layer.kind === 'play') return [layer];
  if (layer.kind !== 'element' && layer.kind !== 'scene') return [];
  const shown = (layer.kind === 'element' ? layer.sides : undefined) ?? [layer.data];
  return shown.filter((data) => data?.kind === 'replay');
}

/** The playbacks `clips` read, by session, with the beatmap time each is read at (the first layer's). */
export function sessionReads(clips: readonly ClipLayer[]): Map<string, SessionTime> {
  const reads = new Map<string, SessionTime>();
  for (const layer of clips) {
    for (const read of readsOf(layer)) {
      if (!reads.has(read.session)) {
        reads.set(read.session, { play: playOf(read), time: read.time });
      }
    }
  }
  return reads;
}
