/**
 * The decoded files of a storyboard's samples, counted against the media memory: a storyboard may
 * name many files, which the preview's mix worker keeps for as long as the mix lives.
 */

import type { Pcm } from '../../export/audio/mix-types.ts';
import { mediaMemory } from '../../render/media/media-memory.ts';

/** The number the next counter's owner name for the memory it reserves gets. */
let nextOwner = 0;

export class StoryboardMemory {
  private readonly owner = `preview-storyboard-samples-${nextOwner++}`;
  private readonly counted = new Set<string>();
  private bytes = 0;
  private released = false;

  /** Counts the decoded file `key`, once however often it is handed over. */
  count(key: string, pcm: Pcm): void {
    if (this.counted.has(key) || this.released) return;
    this.counted.add(key);
    for (const channel of pcm.channels) this.bytes += channel.byteLength;
    mediaMemory.reserve(this.owner, this.bytes);
  }

  /** Lets all of it go (the mix is disposed of). */
  release(): void {
    this.released = true;
    mediaMemory.reserve(this.owner, 0);
  }
}
