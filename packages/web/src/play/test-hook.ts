/**
 * A read-only view of the running playback for the end-to-end tests,
 * exposed as `window.__ordTest`. It only exists in builds made with
 * `ORD_TEST_HOOKS=1` (see `vite.config.ts`); in other builds the code below is
 * removed as dead code.
 */

import type { ProcessedBeatmap } from '@ord/core';
import type { TimelineRange } from './controls.ts';
import type { PlaybackSession } from './session.ts';

declare const __ORD_TEST_HOOKS__: boolean;

/** Exposes the playback until `signal` aborts. Does nothing outside test builds. */
export function exposePlaybackHook(
  session: () => PlaybackSession,
  range: TimelineRange,
  beatmap: ProcessedBeatmap,
  signal: AbortSignal,
): void {
  if (!__ORD_TEST_HOOKS__) return;
  const hook: NonNullable<Window['__ordTest']> = {
    playback() {
      const current = session();
      const game = current.game;
      const counts = game.counts;
      return {
        status: current.status,
        playing: current.playing,
        time: current.time,
        range,
        objectCount: beatmap.hitObjects.length,
        judged: game.objects.filter((object) => object.result !== null).length,
        counts: { ...counts },
        combo: game.combo,
        maxCombo: game.maxCombo,
        score: game.score,
        accuracy: game.accuracy,
        speed: current.playbackSpeed,
        hud: {
          unstableRate: current.hud.hitError.unstableRate,
          marks: current.hud.hitError.marks.length,
          judgements: { ...current.hud.judgements },
          keys: {
            labels: [...current.hud.keys.labels],
            down: [...current.hud.keys.down],
            counts: [...current.hud.keys.counts],
          },
        },
      };
    },
  };
  window.__ordTest = hook;
  signal.addEventListener('abort', () => {
    if (window.__ordTest === hook) {
      window.__ordTest = { playback: () => null };
    }
  });
}
