import { logToApp } from '../page-log.ts';
import { ExportFailure } from './export-failure.ts';

/** The one failure a person reads when the graphics card gives up; `why` goes to the log. */
export function gpuFailure(why: string): ExportFailure {
  logToApp('error', `The graphics card failed: ${why}`);
  return new ExportFailure(
    'The graphics card stopped responding, so the video was not finished. Export it again; if it happens again, close other programs that use the graphics card.',
  );
}
