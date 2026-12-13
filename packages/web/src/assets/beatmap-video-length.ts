import type { AssetInfo } from '@ord/core';
import { mediaLengths } from './asset-catalogue.ts';
import { mediaShape } from './media-shape.ts';

/** How long the beatmap's video `asset` plays, ms: what the file says, else what the library knows; null when neither. */
export async function beatmapVideoLength(
  asset: Pick<AssetInfo, 'sha256' | 'type'>,
): Promise<number | null> {
  const shape = await mediaShape(asset.sha256, asset.type);
  return shape?.durationMs ?? mediaLengths().get(asset.sha256) ?? null;
}
