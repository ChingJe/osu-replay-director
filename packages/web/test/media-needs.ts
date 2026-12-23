import type { MediaNeed } from '../src/render/media/asset-media.ts';

/** The frames of `file` at the file `times`, as the elements that show it need them. */
export function needs(file: string, times: readonly number[], loop = false): MediaNeed[] {
  return times.map((time) => ({ clip: '', file, loop, time }));
}
