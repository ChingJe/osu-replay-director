import { playOf } from '@ord/core/edit';
import type { ClipLayer, PlayNumber } from '@ord/core/edit';

export interface SessionTime {
  readonly play: PlayNumber;
  /** Beatmap time, ms. */
  readonly time: number;
}

/** The playbacks `clips` read, by session, with the beatmap time each is read at (the first layer's). */
export function sessionReads(clips: readonly ClipLayer[]): Map<string, SessionTime> {
  const reads = new Map<string, SessionTime>();
  for (const layer of clips) {
    const read =
      layer.kind === 'play'
        ? layer
        : (layer.kind === 'element' || layer.kind === 'scene') && layer.data?.kind === 'replay'
          ? layer.data
          : null;
    if (read !== null && !reads.has(read.session)) {
      reads.set(read.session, { play: playOf(read), time: read.time });
    }
  }
  return reads;
}
