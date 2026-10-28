/**
 * A read-only view of the exports the render window loaded, for the end-to-end tests: exposed
 * as `window.__ordTestExports`, by job id. It only exists in builds made with `ORD_TEST_HOOKS=1`
 * (see `vite.config.ts`); in other builds the code below is removed as dead code.
 */

import type { LoadedExport } from './frame-renderer.ts';

declare const __ORD_TEST_HOOKS__: boolean;

/** Keeps what job `id` loaded. Does nothing outside test builds. */
export function exposeExportHook(id: string, loaded: LoadedExport): void {
  if (!__ORD_TEST_HOOKS__) return;
  const snapshot: NonNullable<Window['__ordTestExports']>['exports'][string] = structuredClone({
    timeline: { clips: loaded.timeline.clips, durationMs: loaded.timeline.durationMs },
    extent: loaded.timeline.play,
    frameCount: loaded.frameCount,
    results: loaded.scenes?.play ?? null,
    finalPp: loaded.widgets.performance?.finalPp ?? null,
  });
  window.__ordTestExports ??= { exports: {} };
  window.__ordTestExports.exports[id] = snapshot;
}
