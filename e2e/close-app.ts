import { spawnSync } from 'node:child_process';
import type { ElectronApplication } from 'playwright';
import { settlesWithin } from '../test-support/timing.ts';

/** How long an app may take to close before it is killed, ms. */
const CLOSE_TIMEOUT_MS = 10_000;

/** How long a busy app may take to say its process id, ms. */
const ANSWER_TIMEOUT_MS = 2000;

const processIds = new WeakMap<ElectronApplication, Promise<number>>();

/**
 * The process id of the app itself, asked once. On Windows `app.process()` is the shell Playwright
 * starts it through (`launch` in Playwright's `electron.ts`).
 */
export function appProcessId(app: ElectronApplication): Promise<number> {
  const asked = processIds.get(app) ?? (async () => app.evaluate(() => process.pid))();
  processIds.set(app, asked);
  return asked;
}

/** Ends the process `pid` and those it started; false when it could not. */
function killTree(pid: number): boolean {
  if (process.platform === 'win32') {
    const args = ['/pid', String(pid), '/T', '/F'];
    return spawnSync('taskkill', args, { stdio: 'ignore', windowsHide: true }).status === 0;
  }
  try {
    // Playwright makes the app the leader of a group of its own, which its children are in.
    process.kill(-pid, 'SIGKILL');
    return true;
  } catch {
    return false;
  }
}

/** Ends the app as a crash does, with no chance to close anything. */
export async function killApp(app: ElectronApplication): Promise<void> {
  if (!killTree(await appProcessId(app))) throw new Error('The app could not be killed.');
}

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
  let pid = proc.pid;
  const asked = appProcessId(app).then(
    (own) => (pid = own),
    () => {},
  );
  await settlesWithin(asked, ANSWER_TIMEOUT_MS);
  const closed = await settlesWithin(app.close(), CLOSE_TIMEOUT_MS);
  if (closed) return;
  console.warn(`The app did not close within ${CLOSE_TIMEOUT_MS / 1000} s and is killed.`);
  if (pid === undefined || !killTree(pid)) proc.kill('SIGKILL');
}
