// What an end-to-end test file leaves in its worker, whose process goes on to run the next file.
// Used by `e2e/e2e-worker-setup.ts`.
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { settlesWithin, until } from './timing.ts';

/** Node says every program it starts here (https://nodejs.org/api/diagnostics_channel.html#child-process). */
const STARTED = 'child_process';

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

let endEarlier = (): void => {};

/** Watches this process from now on. It ends an earlier watch: a skipped file never finishes its own. */
export function watchLeftovers(): Watch {
  endEarlier();
  const env = { ...process.env };
  const folder = process.cwd();
  const started = new Set<ChildProcess>();
  const note = (message: unknown): void => {
    started.add((message as { process: ChildProcess }).process);
  };
  subscribe(STARTED, note);
  endEarlier = () => unsubscribe(STARTED, note);
  return {
    async finish(graceMs = 5000) {
      endEarlier();
      const found: string[] = [];
      const running = (): ChildProcess[] => [...started].filter(runs);
      await settlesWithin(
        until(() => running().length === 0, { timeoutMs: graceMs }),
        graceMs,
      );
      for (const child of running()) {
        found.push(named(child));
        child.kill('SIGKILL');
      }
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
}
