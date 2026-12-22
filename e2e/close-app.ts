import type { ElectronApplication } from 'playwright';
import { settlesWithin } from '../test-support/timing.ts';

/** How long an app may take to close before it is killed, ms. */
const CLOSE_TIMEOUT_MS = 10_000;

/**
 * Closes the app, and kills it when it does not close in time (a hung GPU process), so that the
 * process is surely gone when this returns (a live one would hold the app's single-instance lock
 * against the next launch).
 */
export async function closeOrKill(app: ElectronApplication): Promise<void> {
  let proc: ReturnType<ElectronApplication['process']>;
  try {
    proc = app.process();
  } catch {
    // Playwright throws here once the app has closed (a test that closed its window itself, or the
    // app quit on its own): there is nothing left to close or kill.
    return;
  }
  const closed = await settlesWithin(app.close(), CLOSE_TIMEOUT_MS);
  if (closed) return;
  console.warn(`The app did not close within ${CLOSE_TIMEOUT_MS / 1000} s and is killed.`);
  // The app's own children (the GPU process among them) are in its group when it leads one;
  // where it does not (Windows, or no pid), the process itself is killed.
  if (proc.pid !== undefined) {
    try {
      process.kill(-proc.pid, 'SIGKILL');
      return;
    } catch {
      // Not a group leader: kill the process alone.
    }
  }
  proc.kill('SIGKILL');
}
