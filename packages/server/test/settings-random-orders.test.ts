/** Writes, syncs, reads, restarts and library moves in seeded random orders never lose settings. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SettingsStore } from '../src/settings/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const injected = vi.hoisted(() => ({
  rename: 'ok' as 'ok' | 'fail' | 'lose',
  /** Put over the settings file while a new one is being written, as a sync may; null removes it. */
  meanwhile: undefined as string | Buffer | null | undefined,
  onReplace: (_file: string): void => {},
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const failure = () => Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' });
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      await actual.writeFile(...args);
      const temporary = String(args[0]);
      if (injected.meanwhile !== undefined && /settings\.json\.[^/\\]+\.tmp$/.test(temporary)) {
        const file = temporary.replace(/\.[^.]+\.tmp$/, '');
        if (injected.meanwhile === null) await actual.rm(file, { force: true });
        else await actual.writeFile(file, injected.meanwhile);
      }
    },
    rename: async (from: string, to: string) => {
      if (!/settings\.json$/.test(to)) return actual.rename(from, to);
      if (injected.rename === 'fail') throw failure();
      injected.onReplace(to);
      await actual.rename(from, to);
      if (injected.rename === 'lose') throw failure();
    },
  };
});

const SEEDS = 200;
const STEPS = 12;

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fileText = (settings: object, version = 1): string =>
  `${JSON.stringify({ format: 'osu-replay-director/settings', version, kind: 'portable', settings }, null, 2)}\n`;

let root: string;
beforeAll(async () => {
  root = await makeTempRoot();
});
afterAll(() => removeTempRoot(root));

it('keeps settings synced from elsewhere in every seeded order', { timeout: 60_000 }, async () => {
  const problems = new Map<string, string>();
  for (let seed = 1; seed <= SEEDS; seed++) {
    const next = random(seed);
    const folders = [path.join(root, `${seed}a`), path.join(root, `${seed}b`)];
    for (const folder of folders) mkdirSync(folder);
    let at = 0;
    const file = (): string => path.join(folders[at]!, 'settings.json');
    const machineFile = path.join(root, `${seed}-machine.json`);
    const open = (): SettingsStore =>
      new SettingsStore({ portableFile: file, machineFile, warn: () => {} });
    let store = open();
    const steps: string[] = [];
    const found = (problem: string): void => {
      if (!problems.has(problem)) problems.set(problem, `seed ${seed}: ${steps.join(' > ')}`);
    };

    let remote = 0;
    let local = 0;
    let gotDefaults = true;
    let blocked = false;
    let page: Record<string, unknown> = {};
    let ownTexts = new Set<string>();
    let elsewhereSinceRead = false;
    let refusedIn: number | null = null;
    const elsewhere = (): [string, string | Buffer | null] => {
      const whole = fileText({ remote: ++remote, layout: 'x'.repeat(60) });
      const kind = Math.floor(next() * 6);
      if (kind <= 1) return [`whole ${remote}`, whole];
      if (kind === 2) return [`cut ${remote}`, whole.slice(0, 40 + Math.floor(next() * 60))];
      if (kind === 3) return ['empty', ''];
      if (kind === 4) return ['gone', null];
      if (next() < 0.5) {
        const zeros = Buffer.alloc(Buffer.byteLength(whole) - 50);
        return [`zeros ${remote}`, Buffer.concat([Buffer.from(whole.slice(0, 50)), zeros])];
      }
      return [`newer ${remote}`, fileText({ remote }, 99)];
    };
    const put = ([name, content]: [string, string | Buffer | null]): void => {
      steps.push(name);
      if (content !== null) elsewhereSinceRead = true;
      if (content === null) rmSync(file(), { force: true });
      else writeFileSync(file(), content);
    };
    const read = async (): Promise<void> => {
      try {
        const settings = await store.read();
        blocked = false;
        gotDefaults = settings.portable === null;
        page = settings.portable ?? {};
        ownTexts = new Set();
        elsewhereSinceRead = false;
        if (!gotDefaults || refusedIn !== at) refusedIn = null;
      } catch {
        blocked = true;
      }
      steps.push(`read ${blocked ? 'blocked' : gotDefaults ? 'defaults' : 'settings'}`);
    };
    const copied = (to: string, content: Buffer): boolean =>
      readdirSync(path.dirname(to)).some(
        (name) =>
          name.startsWith('settings.json.damaged') &&
          readFileSync(path.join(path.dirname(to), name)).equals(content),
      );
    injected.onReplace = (to) => {
      if (!existsSync(to)) return;
      const content = readFileSync(to);
      let parsed: { version?: unknown } | null = null;
      try {
        parsed = JSON.parse(content.toString('utf-8')) as { version?: unknown };
      } catch {
        parsed = null;
      }
      if (parsed?.version === 99) found('a newer version’s file replaced');
      else if (parsed === null) {
        if (!copied(to, content)) found('an unreadable file replaced without a copy');
      } else if (gotDefaults && !ownTexts.has(content.toString('utf-8'))) {
        found('settings from elsewhere replaced by the defaults');
      }
    };

    put(elsewhere());
    await read();
    for (let step = 0; step < STEPS; step++) {
      const action = next();
      if (action < 0.35) put(elsewhere());
      else if (action < 0.8) {
        if (blocked) continue;
        page = { ...page, local: ++local };
        ownTexts.add(fileText(page));
        injected.rename = next() < 0.15 ? 'fail' : next() < 0.15 ? 'lose' : 'ok';
        const meanwhile = next() < 0.15 ? elsewhere() : null;
        injected.meanwhile = meanwhile?.[1];
        if (meanwhile?.[1] != null) elsewhereSinceRead = true;
        steps.push(`write ${local} ${injected.rename}${meanwhile ? ` (${meanwhile[0]})` : ''}`);
        try {
          await store.write('portable', page);
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code === 'CHANGED_ELSEWHERE' && !elsewhereSinceRead && refusedIn === null) {
            found('refused though only this run wrote');
          }
          if (code === 'CHANGED_ELSEWHERE' || code === 'NEWER_VERSION') refusedIn = at;
        }
        injected.meanwhile = undefined;
        injected.rename = 'ok';
      } else if (action < 0.86) await read();
      else if (action < 0.92) {
        store = open();
        refusedIn = null;
        steps.push('restart');
        await read();
      } else if (action < 0.96) {
        await store.read(true);
        steps.push('peek');
      } else {
        const from = file();
        at = 1 - at;
        rmSync(file(), { force: true });
        if (existsSync(from)) {
          copyFileSync(from, file());
          rmSync(from);
        }
        steps.push('move library');
      }
    }

    injected.onReplace = () => {};
    writeFileSync(file(), fileText({ remote: ++remote }));
    store = open();
    await store.read();
    await store.write('portable', { local: -1 }).catch(() => found('a restart did not help'));
  }
  expect(Object.fromEntries(problems)).toEqual({});
});
