/**
 * A view of the studio's preview for the end-to-end tests, exposed as `window.__ordTestPreview`:
 * where it is, and whether the picture is exactly the video's frame at the preview's own frame
 * rate (`status`, which reads no pixels). That rate is the setting's, which may follow the
 * display's, or the one a test pinned with `window.__ordTestPreviewRate`; the frames of the
 * export are the preview's only when both are the same. It also gives a hash of the pixels of
 * the canvas (`snapshot`, read as the export's frame hashes are), and moves the preview to a
 * frame of the video, which the tests cannot do by pointing at the ruler to the frame. It only
 * exists in builds made with `ORD_TEST_HOOKS=1` (see `vite.config.ts`); in other builds the
 * code below is removed as dead code.
 */

import { hasAsset } from '../../assets/asset-catalogue.ts';
import { hashCanvas, litShare } from '../../export/test-hook.ts';
import { blockLevels } from '../../audio/capture/capture-summary.ts';
import { tapRecorder } from '../../audio/capture/tap-recorder.ts';
import type { PreviewHost } from './preview-host.ts';

/** Exposes `host` until the function returned is called. Does nothing outside test builds. */
export function exposePreviewHook(
  host: PreviewHost,
  frameMs: () => number,
  seek: (ms: number) => void,
): () => void {
  const recorder = tapRecorder;
  if (!__ORD_TEST_HOOKS__ || recorder === null) return () => {};
  const status: NonNullable<Window['__ordTestPreview']>['status'] = () => ({
    ready: host.ready,
    playing: host.playing,
    time: host.time,
    frame: host.frame,
    exact: host.exact,
    waiting: host.waiting,
    rate: host.rate,
    dropped: host.dropped,
    exactProgress: host.exactProgress,
    loudnessWait: host.loudnessWait !== null,
    scenesPrepared: host.scenesPrepared,
    sessions: host.sessions,
    audio: host.audio,
    size: host.canvas === null ? null : { width: host.canvas.width, height: host.canvas.height },
  });
  const hook: NonNullable<Window['__ordTestPreview']> = {
    status,
    snapshot: () => ({
      ...status(),
      hash: host.canvas === null ? null : hashCanvas(host.canvas),
      lit: host.canvas === null ? null : litShare(host.canvas),
    }),
    time: () => host.time,
    png: () => (host.canvas === null ? null : host.canvas.toDataURL('image/png')),
    rects: () => Object.fromEntries(host.resolvedRects),
    seekFrame: (index) => seek(index * frameMs()),
    hasAsset: (sha256) => hasAsset(sha256),
    slowDraw: (ms) => host.slowDraw(ms),
    slowWarmUp: (ms) => host.slowWarmUp(ms),
    slowMix: (ms) => host.slowMix(ms),
    loseContext: () => host.loseContext(),
    play: () => host.play(),
    pause: () => host.pause(),
    tap: {
      start: () => recorder.start(),
      note: (label) => recorder.note(label),
      state: () => recorder.state(),
      stop: () => {
        const recording = recorder.stop();
        // Per 10 ms: the RMS and the peak of both channels together.
        const levels = (left: Float32Array, right: Float32Array) =>
          blockLevels(left, right, 48_000);
        const before = levels(recording.left, recording.right);
        const after = levels(recording.finalLeft, recording.finalRight);
        return {
          first: recording.first,
          rms: before.rms,
          peak: before.peak,
          finalFirst: recording.finalFirst,
          finalRms: after.rms,
          finalPeak: after.peak,
          norms: recording.norms.map(([frame, norm]) => [frame, norm]),
          events: [...recording.events],
        };
      },
    },
  };
  window.__ordTestPreview = hook;
  return () => {
    if (window.__ordTestPreview === hook) delete window.__ordTestPreview;
  };
}
