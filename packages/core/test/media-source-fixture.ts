import { checkMediaSource } from '../src/edit/check-clips.ts';

/** Checks the source of a media clip that plays the asset `sha256`. */
export function checkClipSource(sha256: string): void {
  checkMediaSource({ kind: 'asset', asset: { sha256, type: 'mp4', name: 'clip.mp4' } }, 'source');
}
