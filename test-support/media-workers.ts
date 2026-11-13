/**
 * The bundled worker threads of the media code, built once per test run (see `global-setup.ts`).
 * A worker that runs the TypeScript source crashes the test process when it ends, now and then
 * (Node's type stripping, run in a worker thread), so tests start the bundles, as the app does.
 */
import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The scripts of the bundled workers that inspect media files and make media indexes. */
    ordMediaWorkers: { inspect: string; index: string };
  }
}

/** The scripts of the media workers, as the application's services take them. */
export function mediaWorkers(): { mediaWorker: string; indexWorker: string } {
  const { inspect, index } = inject('ordMediaWorkers');
  return { mediaWorker: inspect, indexWorker: index };
}
