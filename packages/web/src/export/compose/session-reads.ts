import type { ClipLayer } from '@ord/core/edit';

/** The playbacks `clips` read, by session, with the beatmap time each is read at (the first layer's). */
export function sessionReads(clips: readonly ClipLayer[]): Map<string, number> {
  const reads = new Map<string, number>();
  for (const layer of clips) {
    const read =
      layer.kind === 'play'
        ? layer
        : (layer.kind === 'element' || layer.kind === 'scene') && layer.data?.kind === 'replay'
          ? layer.data
          : null;
    if (read !== null && !reads.has(read.session)) reads.set(read.session, read.time);
  }
  return reads;
}
