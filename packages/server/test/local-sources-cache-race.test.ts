import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import type { DetectHost } from '../src/installs/detect.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { autoStableFolder, makeTempRoot, removeTempRoot } from './helpers.ts';
import { until } from '../../../test-support/timing.ts';

// Reading an installation (or saving the settings) while something else
// happens: the cached index read at the start while a new setting comes, a
// scan while finding the folder fails, and the settings written while the
// sources close. They are held up here, since nothing else can make them
// slow enough to act in between.

const cacheRead = vi.hoisted(() => ({ hold: null as Promise<void> | null, entered: () => {} }));
const scanRead = vi.hoisted(() => ({
  hold: null as Promise<void> | null,
  entered: () => {},
  release: () => {},
  /** Whether each scan was a full read. */
  forced: [] as boolean[],
}));

/** Holds up the next scans until the returned function is called. */
function holdScans(): { entered: Promise<void>; release: () => void } {
  scanRead.hold = new Promise((resolve) => {
    scanRead.release = () => {
      scanRead.hold = null;
      resolve();
    };
  });
  const entered = new Promise<void>((resolve) => {
    scanRead.entered = resolve;
  });
  return { entered, release: () => scanRead.release() };
}

vi.mock('../src/installs/stable/stable-index.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/installs/stable/stable-index.ts')>();
  return {
    ...original,
    cachedStableIndex: async (...args: Parameters<typeof original.cachedStableIndex>) => {
      if (cacheRead.hold !== null) {
        cacheRead.entered();
        await cacheRead.hold;
      }
      return original.cachedStableIndex(...args);
    },
    scanStable: async (...args: Parameters<typeof original.scanStable>) => {
      scanRead.forced.push(args[0].force === true);
      if (scanRead.hold !== null) {
        scanRead.entered();
        await scanRead.hold;
      }
      return original.scanStable(...args);
    },
  };
});

const settingsWrite = vi.hoisted(() => ({ hold: null as Promise<void> | null, entered: () => {} }));
const folderMade = vi.hoisted(() => ({ hold: null as Promise<void> | null, entered: () => {} }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...original,
    mkdir: async (...args: Parameters<typeof original.mkdir>) => {
      if (folderMade.hold !== null) {
        folderMade.entered();
        await folderMade.hold;
      }
      return original.mkdir(...args);
    },
  };
});

vi.mock('../src/installs/settings.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/installs/settings.ts')>();
  return {
    ...original,
    writeLocalSourceSettings: async (
      ...args: Parameters<typeof original.writeLocalSourceSettings>
    ) => {
      if (settingsWrite.hold !== null) {
        settingsWrite.entered();
        await settingsWrite.hold;
      }
      return original.writeLocalSourceSettings(...args);
    },
  };
});

let root: string;
let home: string;
let opened: LocalSources[];

beforeEach(async () => {
  root = await makeTempRoot();
  home = path.join(root, 'home');
  opened = [];
});

afterEach(async () => {
  cacheRead.hold = null;
  settingsWrite.hold = null;
  folderMade.hold = null;
  scanRead.release();
  await Promise.all(opened.map((sources) => sources.close()));
  await removeTempRoot(root);
});

function makeSources(host: Partial<DetectHost> = {}): LocalSources {
  const sources = new LocalSources({
    settingsFile: path.join(root, 'settings', 'local-sources.json'),
    cacheDir: path.join(root, 'cache'),
    helper: null,
    host: { ...nodeDetectHost(), env: {}, homedir: home, queryRegistry: async () => null, ...host },
  });
  opened.push(sources);
  return sources;
}

it('drops the cached index of the old folder when a new one is chosen while it is read', async () => {
  // The automatic folder, found and cached by the first start.
  await makeFakeStableInstall(autoStableFolder(home));
  const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
  const first = makeSources();
  await first.start();
  await first.idle();
  expect(first.listBeatmapSets('stable').length).toBeGreaterThan(0);
  await first.close();

  // The second start reads the cache of the automatic folder, held up there.
  let releaseCache = (): void => {};
  cacheRead.hold = new Promise((resolve) => {
    releaseCache = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    cacheRead.entered = resolve;
  });
  // The chosen folder's detection hangs; the old folder is dropped meanwhile.
  let releaseChosen = (): void => {};
  const chosenFound = new Promise<void>((resolve) => {
    releaseChosen = resolve;
  });
  let chosenLooks = 0;
  const base = nodeDetectHost();
  const second = makeSources({
    async kind(target) {
      if (target.startsWith(chosen.root)) {
        chosenLooks++;
        await chosenFound;
      }
      return base.kind(target);
    },
  });
  const started = second.start();
  await entered;
  const configured = second.configure({ source: 'stable', mode: 'manual', path: chosen.root });
  await until(() => chosenLooks > 0, { what: 'the new folder to be looked for' });
  cacheRead.hold = null;
  releaseCache();
  await started;
  expect(second.statuses()[0]).toMatchObject({ path: null, state: 'scanning' });
  expect(second.listBeatmapSets('stable')).toEqual([]);

  releaseChosen();
  await configured;
  await second.idle();
  expect(second.statuses()[0]).toMatchObject({ path: chosen.root, state: 'ready' });
});

it('keeps a failure to find the folder when a check was reading it', async () => {
  const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
  const base = nodeDetectHost();
  let failNext = false;
  const sources = makeSources({
    async kind(target) {
      if (failNext && target === path.join(chosen.root, 'osu!.db')) {
        failNext = false;
        throw new Error('EIO');
      }
      return base.kind(target);
    },
  });
  await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
  await sources.idle();
  // A check finds the folder and starts reading it, held up there.
  const scan = holdScans();
  await sources.check();
  await scan.entered;
  // The rescan's detection fails while the check still reads.
  failNext = true;
  await sources.rescan(['stable']);
  scan.release();
  await sources.idle();
  expect(sources.statuses()[0]).toMatchObject({ state: 'stale', problem: 'unreadable' });
  expect(sources.listBeatmapSets('stable').length).toBeGreaterThan(0);
});

for (const request of ['check', 'rescan'] as const) {
  it(`answers a ${request} during a full read with what is found now`, async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    let gone = false;
    const sources = makeSources({
      async kind(target) {
        if (gone && target.startsWith(chosen.root)) return null;
        return base.kind(target);
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await sources.idle();
    // A rescan's full read is held up; the folder goes away meanwhile.
    const scan = holdScans();
    await sources.rescan(['stable']);
    await scan.entered;
    gone = true;
    const answer = request === 'check' ? sources.check() : sources.rescan(['stable']);
    expect((await answer)[0]).toMatchObject({ path: null, state: 'notFound' });
    scan.release();
    await sources.idle();
    expect(sources.statuses()[0]).toMatchObject({ path: null, state: 'notFound' });
  });
}

it('keeps a setting written while closing, without taking it up', async () => {
  const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
  const sources = makeSources();
  await sources.start();
  let releaseWrite = (): void => {};
  settingsWrite.hold = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    settingsWrite.entered = resolve;
  });
  const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
  configured.catch(() => {});
  await entered;
  const closing = sources.close();
  settingsWrite.hold = null;
  releaseWrite();
  await closing;
  await expect(configured).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
  // Saved for the next run, but nothing was looked for or shown.
  const saved = JSON.parse(
    await readFile(path.join(root, 'settings', 'local-sources.json'), 'utf-8'),
  );
  expect(saved.stable).toEqual({ mode: 'manual', path: chosen.root });
  expect(sources.statuses()[0]).toMatchObject({ mode: 'auto', path: null });
  expect(sources.statuses()[0]?.state).not.toBe('scanning');
});

it('reads everything again later when a failed check cancels a rescan', async () => {
  const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
  const base = nodeDetectHost();
  let failNext = false;
  const sources = makeSources({
    async kind(target) {
      if (failNext && target === path.join(chosen.root, 'osu!.db')) {
        failNext = false;
        throw new Error('EIO');
      }
      return base.kind(target);
    },
  });
  await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
  await sources.idle();
  // A rescan's full read is held up; a periodic check fails to find the folder meanwhile.
  const scan = holdScans();
  await sources.rescan(['stable']);
  await scan.entered;
  failNext = true;
  expect((await sources.check())[0]).toMatchObject({ state: 'stale', problem: 'unreadable' });
  scan.release();
  await sources.idle();
  // The next check finds the folder again: it reads everything, as the rescan would have.
  scanRead.forced.length = 0;
  await sources.check();
  await sources.idle();
  expect(scanRead.forced).toEqual([true]);
  expect(sources.statuses()[0]).toMatchObject({ state: 'ready' });
  // Owed once only.
  scanRead.forced.length = 0;
  await sources.check();
  await sources.idle();
  expect(scanRead.forced).toEqual([false]);
});

it('saves nothing when closing while the settings folder is made', async () => {
  const sources = makeSources();
  await sources.start();
  let releaseFolder = (): void => {};
  folderMade.hold = new Promise((resolve) => {
    releaseFolder = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    folderMade.entered = resolve;
  });
  const configured = sources.configure({ source: 'stable', mode: 'off' });
  configured.catch(() => {});
  await entered;
  const closing = sources.close();
  folderMade.hold = null;
  releaseFolder();
  await closing;
  await expect(configured).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
  await expect(readFile(path.join(root, 'settings', 'local-sources.json'))).rejects.toThrow();
  expect(sources.statuses()[0]?.mode).toBe('auto');
});
