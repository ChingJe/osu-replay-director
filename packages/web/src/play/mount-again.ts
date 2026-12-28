import type { FrameShape } from '@ord/core';
import { sameLook } from '../project/load-look.ts';
import type { LoadLook } from '../project/load-look.ts';

export interface MountedPlayback {
  /** Null before a frame is drawn. */
  readonly frame: FrameShape | null;
  readonly look: LoadLook;
}

/**
 * Whether the playback `mounted` is kept, or mounted again now or `later`, for a project of the
 * shape `shape` and the look `wanted`. `held`: an export is set up, which another skin waits for.
 */
export function mountAgain(
  mounted: MountedPlayback,
  shape: FrameShape,
  wanted: LoadLook,
  held: boolean,
): 'keep' | 'later' | 'now' {
  if (mounted.frame !== null && mounted.frame !== shape) return 'now';
  if (sameLook(wanted, mounted.look)) return 'keep';
  const { skinId, others } = mounted.look;
  const inMountedSkins = wanted.others.map((other, index) => ({
    ...other,
    skinId: others[index]?.skinId ?? other.skinId,
  }));
  const onlySkin = sameLook({ ...wanted, skinId, others: inMountedSkins }, mounted.look);
  return held && onlySkin ? 'later' : 'now';
}
