/**
 * The flags a still picture or a preview of a style holds, and what a frame does about one that
 * cannot be read: it is taken out of the values, so that the style writes the country's code.
 */

import type { ImageRef, Value } from '@ord/core';
import type { DrawablePicture } from '../pack/pack-node-view.ts';
import type { AssetMedia, Picture } from './asset-media.ts';
import { flagKey } from './flag-files.ts';

/** The values of a pack that are a flag. */
const FLAG_VALUES = ['player.flag', 'token.flag'] as const;

export function withoutUnreadableFlags(
  values: Map<string, Value>,
  media: Pick<AssetMedia, 'peek'>,
): void {
  for (const name of FLAG_VALUES) {
    const flag = values.get(name) as ImageRef | null | undefined;
    if (flag == null) continue;
    const status = media.peek(flagKey(flag.id))?.status;
    if (status !== 'failed' && status !== 'missing') continue;
    values.set(name, null);
    values.set(`${name}.ratio`, 1);
  }
}

export class HeldFlags {
  private readonly held = new Map<string, Picture>();
  private readonly media: AssetMedia;

  constructor(media: AssetMedia) {
    this.media = media;
  }

  /** The flag of `code` as it can be drawn now; loaded on the first ask. */
  picture(code: string): DrawablePicture | null {
    let flag = this.held.get(code);
    if (flag === undefined) {
      flag = this.media.use(flagKey(code));
      this.held.set(code, flag);
    }
    const texture = flag.textureAt(0);
    return texture === null ? null : { texture, slice: null };
  }

  /** Waits for the flags asked for that are still loading; true when a frame must be drawn again. */
  async settle(): Promise<boolean> {
    const loading = [...this.held.values()].filter((flag) => flag.status === 'loading');
    await Promise.all(loading.map((flag) => flag.loaded));
    return loading.length > 0;
  }

  release(): void {
    for (const flag of this.held.values()) this.media.release(flag);
    this.held.clear();
  }
}
