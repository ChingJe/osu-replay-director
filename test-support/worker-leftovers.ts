// What an end-to-end test file leaves in its worker, whose process goes on to run the next file.
// Used by `e2e/e2e-worker-setup.ts`.
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { settlesWithin, until } from './timing.ts';

/** Node says every program it starts here (https://nodejs.org/api/diagnostics_channel.html#child-process). */
const STARTED = 'child_process';

/** How long a program that was killed may take to be gone. */
const KILLED_MS = 5000;

const runs = (child: ChildProcess): boolean =>
  child.pid !== undefined && child.exitCode === null && child.signalCode === null;

/** `child` for a message; its arguments can hold a path only this file used, which tells which it was. */
const named = (child: ChildProcess): string =>
  `the program ${path.basename(child.spawnfile)} (process ${child.pid}: ${child.spawnargs.slice(1).join(' ').slice(-200)})`;

/** The names of the variables of `before` and `now` that differ (a value could be a secret). */
function changedNames(before: NodeJS.ProcessEnv, now: NodeJS.ProcessEnv): string[] {
  const names = new Set([...Object.keys(before), ...Object.keys(now)]);
  return [...names].filter((name) => before[name] !== now[name]).sort();
}

export interface Watch {
  /**
   * Ends the watch and puts right what is not as it was; resolves to what that was, in words.
   * A program that is ending has `graceMs` to do so.
   */
  finish(graceMs?: number): Promise<string[]>;
}

let unfinished: Watch | null = null;

/**
 * Finishes the watch of the file before when that file could not: the hooks of a file that is
 * skipped, or whose import fails, never run.
 */
export async function finishEarlierWatch(): Promise<string[]> {
  return (await unfinished?.finish()) ?? [];
}

/** Watches this process from now on. */
export function watchLeftovers(): Watch {
  const env = { ...process.env };
  const folder = process.cwd();
  const started = new Set<ChildProcess>();
  const note = (message: unknown): void => {
    started.add((message as { process: ChildProcess }).process);
  };
  subscribe(STARTED, note);
  const watch: Watch = {
    async finish(graceMs = 5000) {
      if (unfinished === watch) unfinished = null;
      unsubscribe(STARTED, note);
      const found: string[] = [];
      const running = (): ChildProcess[] => [...started].filter(runs);
      const ended = (ms: number) =>
        settlesWithin(
          until(() => running().length === 0, { timeoutMs: ms }),
          ms,
        );
      await ended(graceMs);
      for (const child of running()) {
        found.push(named(child));
        child.kill('SIGKILL');
      }
      await ended(KILLED_MS);
      for (const name of changedNames(env, process.env)) {
        found.push(`the environment variable ${name}`);
        if (env[name] === undefined) delete process.env[name];
        else process.env[name] = env[name];
      }
      if (process.cwd() !== folder) {
        found.push(`the working folder ${process.cwd()}`);
        process.chdir(folder);
      }
      return found;
    },
  };
  unfinished = watch;
  return watch;
}
