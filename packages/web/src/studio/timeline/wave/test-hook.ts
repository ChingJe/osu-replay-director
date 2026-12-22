/**
 * The waveform of a media file's sound as the end-to-end tests ask for it
 * (`window.__ordTestPeaks`): the peaks the timeline would draw for the part of the file a clip
 * shows, made by decoding windows or read from the cache folder. It only exists in builds made
 * with `ORD_TEST_HOOKS=1` (see `vite.config.ts`).
 */

import { toBase64 } from '@ord/core';
import { TrackPeaks, openTrack } from './container-peaks.ts';

/** Exposes the hook. Does nothing outside test builds. */
export function installPeaksHook(): void {
  if (!__ORD_TEST_HOOKS__) return;
  window.__ordTestPeaks = {
    containerPeaks: async (sha256, { stream, ...shown }) => {
      const track = new TrackPeaks(() => openTrack(sha256, stream));
      await new Promise<void>((resolve) => track.ask(shown, resolve));
      const found = track.ask(shown, () => {});
      if (found === null || found === 'failed') return null;
      const bytes = new Uint8Array(
        found.peaks.buffer,
        found.peaks.byteOffset,
        found.peaks.byteLength,
      );
      return { binMs: found.binMs, length: found.peaks.length, peaks: toBase64(bytes) };
    },
  };
}
