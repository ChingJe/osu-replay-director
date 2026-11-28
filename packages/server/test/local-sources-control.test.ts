import {
  copyFile,
  mkdir,
  readFile,
  rename,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import type { LocalSourceStatus } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeFakeLazerInstall } from '../../../test-support/lazer-install.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import type { FakeStableInstall } from '../../../test-support/stable-install.ts';
import { dataPaths, openLibrary } from '../src/index.ts';
import type { DetectHost } from '../src/installs/detect.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { LocalSources } from '../src/installs/sources.ts';
import type { LocalSourcesOptions } from '../src/installs/sources.ts';
import {
  autoLazerFolder,
  autoStableFolder,
  isCaseSensitiveDir,
  makeTempRoot,
  removeTempRoot,
  settled,
} from './helpers.ts';
import { nextTurn, quietFor, settlesWithin, until } from '../../../test-support/timing.ts';

// The order of the control operations (start, configure, rescan, check)
// when they overlap. Only stable is used; lazer has no helper here.

let root: string;
let home: string;
let settingsFile: string;
let opened: LocalSources[];

beforeEach(async () => {
  root = await makeTempRoot();
  home = path.join(root, 'home');
  settingsFile = path.join(root, 'settings', 'local-sources.json');
  opened = [];
});

afterEach(async () => {
  await Promise.all(opened.map((sources) => sources.close()));
  await removeTempRoot(root);
});

/** stable where automatic detection looks for it first on this platform. */
function autoStable(): Promise<FakeStableInstall> {
  return makeFakeStableInstall(autoStableFolder(home));
}

function makeSources(
  host: Partial<DetectHost> = {},
  options: Partial<LocalSourcesOptions> = {},
): LocalSources {
  const sources = new LocalSources({
    settingsFile,
    cacheDir: path.join(root, 'cache'),
    helper: null,
    // Never the machine's own osu! folders: no registry, no overrides, a temporary home.
    host: { ...nodeDetectHost(), env: {}, homedir: home, queryRegistry: async () => null, ...host },
    ...options,
  });
  opened.push(sources);
  return sources;
}

/**
 * Something to wait for that stays pending until `release` is called. `arrivals` counts how
 * many times it was waited on, so that a test can wait for code to reach it.
 */
function gate(): { wait: PromiseLike<void>; release: () => void; arrivals: () => number } {
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let arrivals = 0;
  const wait: PromiseLike<void> = {
    // biome-ignore lint/suspicious/noThenProperty: a thenable is the point: its being awaited is counted.
    then(onFulfilled, onRejected) {
      arrivals++;
      return released.then(onFulfilled, onRejected);
    },
  };
  return { wait, release, arrivals: () => arrivals };
}

async function writeSettings(settings: unknown): Promise<void> {
  await mkdir(path.dirname(settingsFile), { recursive: true });
  await writeFile(settingsFile, JSON.stringify(settings));
}

describe('LocalSources before and during the start', () => {
  it('starts by itself for a check, and answers it with the saved settings', async () => {
    await autoStable();
    await writeSettings({ version: 1, stable: { mode: 'off' }, lazer: { mode: 'off' } });
    const reads: string[] = [];
    const base = nodeDetectHost();
    const sources = makeSources({
      async kind(target) {
        reads.push(target);
        return base.kind(target);
      },
    });
    const [stableStatus] = await sources.check();
    expect(stableStatus).toMatchObject({ mode: 'off', state: 'off', path: null });
    expect(reads).toEqual([]);
    expect(await sources.currentStatuses()).toEqual([
      expect.objectContaining({ mode: 'off', state: 'off' }),
      expect.objectContaining({ mode: 'off', state: 'off' }),
    ]);
  });

  it('starts by itself when asked before the start, and the start keeps the new setting', async () => {
    const auto = await autoStable();
    const manual = await makeFakeStableInstall(path.join(root, 'manual'));
    const sources = makeSources();
    const configured = await sources.configure({
      source: 'stable',
      mode: 'manual',
      path: manual.root,
    });
    await sources.start();
    expect(configured.path).toBe(manual.root);
    const [stableStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({ mode: 'manual', path: manual.root, state: 'ready' });
    expect(stableStatus?.path).not.toBe(auto.root);
  });

  it("keeps the other source's saved setting when one is configured before the start", async () => {
    await autoStable();
    const manual = await makeFakeStableInstall(path.join(root, 'manual'));
    await writeSettings({ version: 1, stable: { mode: 'auto' }, lazer: { mode: 'off' } });
    const sources = makeSources();
    await sources.configure({ source: 'stable', mode: 'manual', path: manual.root });
    const saved = JSON.parse(await readFile(settingsFile, 'utf-8'));
    expect(saved.lazer).toEqual({ mode: 'off' });
    expect(saved.stable).toEqual({ mode: 'manual', path: manual.root });
    const [stableStatus, lazerStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({ mode: 'manual', path: manual.root });
    expect(lazerStatus).toMatchObject({ mode: 'off', state: 'off' });
  });

  it("lists the cached index to the library's first requests, before the start", async () => {
    await autoStable();
    const first = makeSources();
    await first.start();
    await settled(first);
    const count = first.listBeatmapSets('stable').length;
    expect(count).toBeGreaterThan(0);
    await first.close();

    // Asked for the statuses first, without a start...
    const second = makeSources();
    expect((await second.currentStatuses())[0]?.path).not.toBeNull();
    expect(second.listBeatmapSets('stable')).toHaveLength(count);
    await second.close();

    // ...or for the library's list first.
    const third = makeSources();
    const library = await openLibrary({
      paths: dataPaths(path.join(root, 'library')),
      builtinSkins: path.join(root, 'no-builtin-skins'),
      local: third,
      logger: { warn: () => {}, error: () => {} },
    });
    expect(await library.listBeatmapSets()).toHaveLength(count);
  });

  it('never scans the old folder at the start when a new one was chosen meanwhile', async () => {
    const auto = await autoStable();
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const lazerFound = gate();
    const chosenFound = gate();
    const sources = makeSources({
      async kind(target) {
        if (target.startsWith(chosen.root)) await chosenFound.wait;
        return base.kind(target);
      },
      // lazer is looked for in its default folder: its detection holds up the start.
      async readText(target) {
        if (target.startsWith(autoLazerFolder(home) + path.sep)) {
          await lazerFound.wait;
        }
        return base.readText(target);
      },
    });
    const started = sources.start();
    await until(() => sources.statuses()[0]?.path === auto.root);
    expect(sources.statuses()[0]?.path).toBe(auto.root);
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await until(() => chosenFound.arrivals() >= 1, { what: 'the new folder to be looked for' });
    lazerFound.release();
    await started;
    // The finished start must not go on to scan the old folder.
    await quietFor(300);
    // The automatic folder was found before the new setting: it is not scanned
    // (its cache is not written, nothing is listed).
    await expect(
      readFile(path.join(root, 'cache', 'local', 'stable-index.json')),
    ).rejects.toThrow();
    expect(sources.listBeatmapSets('stable')).toEqual([]);
    chosenFound.release();
    await configured;
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });
});

describe('LocalSources with operations at the same time', () => {
  it('saves a new setting while a check still waits on a hung detection', async () => {
    const auto = await autoStable();
    const manual = await makeFakeStableInstall(path.join(root, 'manual'));
    const base = nodeDetectHost();
    let hang = false;
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sources = makeSources({
      async kind(target) {
        if (hang && target.startsWith(auto.root)) await gate;
        return base.kind(target);
      },
    });
    await sources.start();
    await settled(sources);
    hang = true;
    const check = sources.check();
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: manual.root });
    expect(await settlesWithin(configured, 2000)).toBe(true);
    expect(await configured).toMatchObject({ mode: 'manual', path: manual.root });
    expect(await settlesWithin(sources.rescan(['stable']), 2000)).toBe(true);
    release();
    await check;
    expect((await settled(sources))[0]).toMatchObject({ path: manual.root, state: 'ready' });
  });

  it('runs one detection at a time, and answers later checks with a newer one', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const songs = path.join(chosen.root, 'Songs');
    const base = nodeDetectHost();
    const songsFound = gate();
    let hang = false;
    let waiting = 0;
    let looks = 0;
    const sources = makeSources({
      async kind(target) {
        // Each detection looks for osu!.db once.
        if (target === path.join(chosen.root, 'osu!.db')) looks++;
        const kind = await base.kind(target);
        if (hang && target === songs) {
          // The first detection sees the folder, then hangs before it is done.
          hang = false;
          waiting++;
          await songsFound.wait;
        }
        return kind;
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    hang = true;
    const first = sources.check();
    await until(() => waiting === 1);
    await rename(chosen.root, path.join(root, 'moved'));
    const looksBefore = looks;
    const later = [sources.check(), sources.check(), sources.check()];
    // The later checks must not start a detection of their own.
    await quietFor(100);
    // The later checks wait for the hung detection instead of starting their own.
    expect(waiting).toBe(1);
    expect(looksBefore).toBeGreaterThan(0);
    expect(looks).toBe(looksBefore);
    songsFound.release();
    const answers = await Promise.all(later);
    await first;
    // All three are answered by one detection after the hung one, which saw the folder gone.
    expect(looks).toBe(looksBefore + 1);
    for (const answer of answers)
      expect(answer[0]).toMatchObject({ path: null, state: 'notFound' });
    // The folder is gone: the detection that saw it must not have the last word.
    expect((await settled(sources))[0]).toMatchObject({ path: null, state: 'notFound' });
  });

  it('tells that the lists changed when the folder is turned off', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const changed: string[][] = [];
    const sources = makeSources({}, { onChange: (kinds) => changed.push([...kinds]) });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    expect(sources.listBeatmapSets('stable').length).toBeGreaterThan(0);
    changed.length = 0;
    await sources.configure({ source: 'stable', mode: 'off' });
    await settled(sources);
    expect(sources.listBeatmapSets('stable')).toEqual([]);
    expect(changed.flat()).toEqual(expect.arrayContaining(['songs', 'skins', 'replays']));
  });

  it('tells each state once when a new folder is chosen', async () => {
    const first = await makeFakeStableInstall(path.join(root, 'first'));
    const second = await makeFakeStableInstall(path.join(root, 'second'));
    const heard: string[] = [];
    const sources = makeSources(
      {},
      { onStatus: (statuses) => heard.push(JSON.stringify(statuses[0])) },
    );
    await sources.configure({ source: 'stable', mode: 'manual', path: first.root });
    await settled(sources);
    heard.length = 0;
    await sources.configure({ source: 'stable', mode: 'manual', path: second.root });
    await settled(sources);
    expect(heard.length).toBeGreaterThan(1);
    for (let i = 1; i < heard.length; i++) expect(heard[i]).not.toBe(heard[i - 1]);
    expect(JSON.parse(heard.at(-1)!)).toMatchObject({ path: second.root, state: 'ready' });
  });

  it('shows a scan, not the old state, until a new folder is found', async () => {
    const auto = await autoStable();
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const chosenFound = gate();
    const heard: LocalSourceStatus[] = [];
    const sources = makeSources(
      {
        async kind(target) {
          if (target.startsWith(chosen.root)) await chosenFound.wait;
          return base.kind(target);
        },
      },
      { onStatus: (statuses) => heard.push(statuses[0]!) },
    );
    await sources.start();
    expect((await settled(sources))[0]).toMatchObject({ path: auto.root, state: 'ready' });
    heard.length = 0;
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await until(() => heard.at(-1)?.state === 'scanning');
    // Told to the listeners (the page), not only there to be asked for.
    expect(heard.at(-1)).toMatchObject({ mode: 'manual', state: 'scanning' });
    expect(sources.statuses()[0]).toMatchObject({ mode: 'manual', state: 'scanning' });
    chosenFound.release();
    await configured;
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('finds the folder again for a rescan while a check still hangs', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const disk = gate();
    let hangOnce = false;
    const sources = makeSources({
      async kind(target) {
        if (hangOnce && target.startsWith(chosen.root + path.sep)) {
          hangOnce = false;
          await disk.wait;
        }
        return base.kind(target);
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    hangOnce = true;
    const check = sources.check();
    await until(() => !hangOnce);
    // The disk answers again; the rescan does not wait for the hung detection.
    const rescan = sources.rescan(['stable']);
    expect(await settlesWithin(rescan, 1500)).toBe(true);
    disk.release();
    await check;
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('reads everything again for a rescan while older detections hang', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const plan: (PromiseLike<void> | null)[] = [];
    let progress = 0;
    const sources = makeSources(
      {
        async kind(target) {
          const kind = await base.kind(target);
          // Each detection looks for osu!.db once, and waits on the next planned gate.
          if (target === path.join(chosen.root, 'osu!.db')) await plan.shift();
          return kind;
        },
      },
      { onProgress: () => progress++ },
    );
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const first = gate();
    const rescanned = gate();
    plan.push(first.wait, rescanned.wait, null);
    // A check hangs; a second one waits for the next detection.
    const checks = [sources.check()];
    await until(() => plan.length === 2);
    checks.push(sources.check());
    await nextTurn();
    progress = 0;
    // The rescan starts its own detection, which hangs for a while too.
    const rescan = sources.rescan(['stable']);
    await until(() => plan.length === 1);
    rescanned.release();
    await rescan;
    await settled(sources);
    expect(progress).toBeGreaterThan(0);
    // The older detection ends last: it is dropped, and the checks were answered.
    first.release();
    expect(await settlesWithin(Promise.all(checks), 1000)).toBe(true);
    // Give the dropped detection time to end: `idle` does not wait for it.
    await quietFor(50);
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('answers a check asked during a rescan without waiting for an older hung detection', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const plan: (PromiseLike<void> | null)[] = [];
    const sources = makeSources({
      async kind(target) {
        const kind = await base.kind(target);
        if (target === path.join(chosen.root, 'osu!.db')) await plan.shift();
        return kind;
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const hung = gate();
    const rescanned = gate();
    plan.push(hung.wait, rescanned.wait);
    // A check hangs on the disk, and another waits for it.
    const older = [sources.check()];
    await until(() => plan.length === 1);
    older.push(sources.check());
    await nextTurn();
    const rescan = sources.rescan(['stable']);
    await until(() => plan.length === 0);
    // Asked while the rescan's detection runs: it waits for that one, not the hung one.
    const check = sources.check();
    await nextTurn();
    rescanned.release();
    expect(await settlesWithin(rescan, 1500)).toBe(true);
    expect(await settlesWithin(check, 2000)).toBe(true);
    hung.release();
    await Promise.all(older);
  });

  it('drops the result of a detection that started before one already installed', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const plan: (PromiseLike<void> | null)[] = [];
    const sources = makeSources({
      async kind(target) {
        const kind = await base.kind(target);
        if (target === path.join(chosen.root, 'osu!.db')) await plan.shift();
        return kind;
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const hung = gate();
    plan.push(hung.wait, null);
    // A check sees the folder, then hangs; meanwhile the folder goes away.
    const check = sources.check();
    await until(() => plan.length === 1);
    await rename(chosen.root, path.join(root, 'moved'));
    await sources.rescan(['stable']);
    expect(sources.statuses()[0]).toMatchObject({ path: null, state: 'notFound' });
    hung.release();
    await check;
    expect((await settled(sources))[0]).toMatchObject({ path: null, state: 'notFound' });
  });

  it('drops the result of a detection of the old setting', async () => {
    const old = await makeFakeStableInstall(path.join(root, 'old'));
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const oldFound = gate();
    const chosenFound = gate();
    let hangOld = false;
    const sources = makeSources({
      async kind(target) {
        const kind = await base.kind(target);
        if (hangOld && target === path.join(old.root, 'osu!.db')) await oldFound.wait;
        if (target.startsWith(chosen.root + path.sep)) await chosenFound.wait;
        return kind;
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: old.root });
    await settled(sources);
    hangOld = true;
    const check = sources.check();
    await nextTurn();
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await until(() => chosenFound.arrivals() >= 1, { what: 'the new folder to be looked for' });
    // The old setting's detection ends first, while the new folder is still being found.
    oldFound.release();
    await check;
    // The state must stay "scanning" for the new folder.
    await quietFor(100);
    expect(sources.statuses()[0]).toMatchObject({ mode: 'manual', state: 'scanning' });
    chosenFound.release();
    await configured;
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('shows an error, not a scan, when finding the new folder fails', async () => {
    await autoStable();
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    let fail = true;
    const heard: LocalSourceStatus[] = [];
    const sources = makeSources(
      {
        async kind(target) {
          if (fail && target.startsWith(chosen.root)) {
            fail = false;
            throw new Error('EIO');
          }
          return base.kind(target);
        },
      },
      { onStatus: (statuses) => heard.push(statuses[0]!) },
    );
    await sources.start();
    await settled(sources);
    const status = await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    expect(status).toMatchObject({ mode: 'manual', state: 'error', problem: 'unreadable' });
    expect(heard.at(-1)).toMatchObject({ state: 'error', problem: 'unreadable' });
    // The next check finds it.
    await sources.check();
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('answers a check with the next detection even while checks keep coming', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    // Checks are paced by the detections, not by the clock: every look at the
    // chosen folder makes a new check while that detection is still running.
    const limit = 30;
    let slow = false;
    const checks: Promise<unknown>[] = [];
    const sources = makeSources({
      async kind(target) {
        if (slow && checks.length < limit && target.startsWith(chosen.root + path.sep)) {
          checks.push(sources.check());
          // Timers run after the new check has asked for its detection.
          await nextTurn();
        }
        return base.kind(target);
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    slow = true;
    let issuedWhenAnswered = -1;
    checks.push(
      sources.check().then(() => {
        issuedWhenAnswered = checks.length;
      }),
    );
    // A check made during a detection is pushed before it ends, so once every
    // check listed is answered no further one can come.
    for (let waited = 0; waited < checks.length;) {
      waited = checks.length;
      await Promise.all(checks.slice(0, waited));
    }
    slow = false;
    // The checks made during the first detection share one later detection,
    // so the first is answered by its own detection; were each check to start
    // a detection of its own, the first would wait until the checks stop.
    expect(issuedWhenAnswered).toBeGreaterThan(1);
    expect(issuedWhenAnswered).toBeLessThan(limit / 2);
    // The checks kept coming after it was answered, and every one was answered.
    expect(checks.length).toBe(limit);
  });

  it('saves both settings when both installations are configured at once', async () => {
    const sources = makeSources();
    await sources.start();
    await Promise.all([
      sources.configure({ source: 'stable', mode: 'off' }),
      sources.configure({ source: 'lazer', mode: 'off' }),
    ]);
    const saved = JSON.parse(await readFile(settingsFile, 'utf-8'));
    expect(saved.stable).toEqual({ mode: 'off' });
    expect(saved.lazer).toEqual({ mode: 'off' });
  });
});

describe('LocalSources when closing, and with listeners that fail', () => {
  it('waits for an operation in progress when closing, then saves nothing', async () => {
    const auto = await autoStable();
    const base = nodeDetectHost();
    let slow = false;
    const slowDisk = gate();
    const sources = makeSources({
      async kind(target) {
        if (slow && target.startsWith(auto.root)) {
          await slowDisk.wait;
        }
        return base.kind(target);
      },
    });
    await sources.start();
    await settled(sources);
    slow = true;
    let checked = false;
    void sources.check().then(() => {
      checked = true;
    });
    await until(() => slowDisk.arrivals() >= 1, { what: "the check's detection to hang" });
    const closing = sources.close();
    slowDisk.release();
    await closing;
    expect(checked).toBe(true);
    await expect(sources.configure({ source: 'stable', mode: 'off' })).rejects.toMatchObject({
      code: 'SOURCE_UNAVAILABLE',
    });
    // Closed comes first, before the request is even looked at.
    await expect(
      sources.configure({ source: 'stable', mode: 'manual', path: 'relative' }),
    ).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    await expect(readFile(settingsFile)).rejects.toThrow();
  });

  it('saves nothing for a configuration still waiting when closing', async () => {
    const sources = makeSources();
    await sources.start();
    const configured = sources.configure({ source: 'stable', mode: 'off' });
    await sources.close();
    await expect(configured).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    // Not even the settings folder is made.
    await expect(stat(path.dirname(settingsFile))).rejects.toThrow();
    expect(sources.statuses()[0]?.mode).toBe('auto');
  });

  it('shows no scan after closing during one', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const sources = makeSources();
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    // A rescan's full read, then one of a new setting, each cancelled by closing.
    await sources.rescan(['stable']);
    expect(sources.statuses()[0]?.state).toBe('scanning');
    await sources.close();
    expect(sources.statuses()[0]?.state).not.toBe('scanning');
    const other = makeSources();
    await other.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    expect(other.statuses()[0]?.state).toBe('scanning');
    await other.close();
    expect(other.statuses()[0]?.state).not.toBe('scanning');
  });

  it('starts no detection once closed, not even one asked for before', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const hung = gate();
    let hang = false;
    let looks = 0;
    const sources = makeSources({
      async kind(target) {
        const kind = await base.kind(target);
        if (target === path.join(chosen.root, 'osu!.db')) {
          looks++;
          if (hang) {
            hang = false;
            await hung.wait;
          }
        }
        return kind;
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    hang = true;
    // One check hangs; another waits for the next detection.
    const checks = [sources.check()];
    await nextTurn();
    checks.push(sources.check());
    await nextTurn();
    const closing = sources.close();
    const looksAtClose = looks;
    hung.release();
    await closing;
    await Promise.all(checks);
    // Closing must not start another detection.
    await quietFor(100);
    expect(looks).toBe(looksAtClose);
  });

  it('starts from the cache and rescans even when the listeners throw', async () => {
    await autoStable();
    const first = makeSources();
    await first.start();
    await settled(first);
    await first.close();

    const warnings: string[] = [];
    const fail = (): never => {
      throw new Error('listener');
    };
    // The cached index changes the lists at the start, so the change listener is called.
    const sources = makeSources(
      {},
      {
        warn: (message) => warnings.push(message),
        onStatus: fail,
        onChange: fail,
        onProgress: fail,
      },
    );
    await sources.start();
    expect(sources.listBeatmapSets('stable').length).toBeGreaterThan(0);
    expect((await settled(sources))[0]).toMatchObject({ state: 'ready' });
    // A rescan is shown with its progress, so the progress listener is called too.
    await sources.rescan(['stable']);
    const [stableStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({ state: 'ready' });
    expect(stableStatus?.problem).toBeUndefined();
    expect(warnings).toEqual(
      expect.arrayContaining([
        'A listener of the osu! source states failed.',
        'A listener of the library changes failed.',
        'A listener of the scan progress failed.',
      ]),
    );
  });
});

describe('LocalSources and the cache folder', () => {
  it('refuses an installation that holds the cache folder, or lies inside it', async () => {
    const install = await makeFakeStableInstall(path.join(root, 'osu!'));
    const lazerRoot = path.join(root, 'cache', 'lazer-data');
    await makeFakeLazerInstall(lazerRoot, {});
    const sources = makeSources({}, { cacheDir: path.join(install.root, 'ord-cache') });
    await sources.configure({ source: 'stable', mode: 'manual', path: install.root });
    const [stableStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({
      path: install.root,
      state: 'error',
      problem: 'overlapsCache',
      counts: { beatmapSets: 0 },
    });
    expect(sources.listBeatmapSets('stable')).toEqual([]);

    const inside = makeSources({}, { cacheDir: path.join(root, 'cache') });
    const lazerStatus = await inside.configure({
      source: 'lazer',
      mode: 'manual',
      path: lazerRoot,
    });
    expect(lazerStatus).toMatchObject({ state: 'error', problem: 'overlapsCache' });
  });

  it('refuses a Songs folder that overlaps the cache folder, and reads again once it does not', async () => {
    const install = await makeFakeStableInstall(path.join(root, 'osu!'));
    const cacheDir = path.join(root, 'shared', 'cache');
    const sources = makeSources({}, { cacheDir });
    const status = await sources.configure({
      source: 'stable',
      mode: 'manual',
      path: install.root,
      songsPath: path.join(root, 'shared'),
    });
    expect(status).toMatchObject({ state: 'error', problem: 'overlapsCache' });

    const fixed = await sources.configure({ source: 'stable', mode: 'manual', path: install.root });
    expect(fixed.problem).toBeUndefined();
    const [stableStatus] = await settled(sources);
    expect(stableStatus).toMatchObject({ state: 'ready', path: install.root });
    expect(stableStatus?.counts.beatmapSets).toBeGreaterThan(0);
  });

  // Symbolic links need extra rights on Windows.
  it.skipIf(process.platform === 'win32')(
    'drops the index of a folder that comes to hold the cache folder',
    async () => {
      const install = await makeFakeStableInstall(path.join(root, 'osu!'));
      const link = path.join(root, 'link');
      await symlink(install.root, link);
      const sources = makeSources();
      await sources.configure({ source: 'stable', mode: 'manual', path: link });
      await settled(sources);
      expect(sources.listBeatmapSets('stable').length).toBeGreaterThan(0);
      // The same folder setting now leads to a folder that holds the cache folder.
      await mkdir(path.join(root, 'Songs'));
      await unlink(link);
      await symlink(root, link);
      const [status] = await sources.check();
      expect(status).toMatchObject({ path: link, state: 'error', problem: 'overlapsCache' });
      expect(status?.counts.beatmapSets).toBe(0);
      expect(sources.listBeatmapSets('stable')).toEqual([]);
    },
  );
});

describe('LocalSources and stable replay names', () => {
  it.skipIf(process.platform === 'win32')(
    'lists the cached sets at the next start despite a replay named like a device',
    async () => {
      const install = await autoStable();
      await copyFile(
        path.join(install.root, 'Replays', 'exported.OSR'),
        path.join(install.root, 'Replays', 'aux.osr'),
      );
      const first = makeSources();
      await first.start();
      await settled(first);
      const sets = first.listBeatmapSets('stable').length;
      expect(sets).toBeGreaterThan(0);
      await first.close();

      const second = makeSources();
      await second.start();
      // Listed from the cache at once, before any scan ended.
      expect(second.listBeatmapSets('stable')).toHaveLength(sets);
    },
  );
});

describe('LocalSources serving files', () => {
  it('finds a file renamed in a set once the installation was read again', async (context) => {
    const install = await autoStable();
    const set = path.join(install.root, 'Songs', install.folders.alpha);
    if (!(await isCaseSensitiveDir(set))) context.skip('needs a case-sensitive folder');
    await writeFile(path.join(set, 'pic.png'), 'png');
    const sources = makeSources();
    await sources.start();
    await settled(sources);
    const segments = [install.folders.alpha, 'PIC.png'];
    expect(await sources.resolve('stable', 'songs', segments)).toMatchObject({ ok: true });
    // Renamed: the folder's listing kept for serving files is out of date...
    await rename(path.join(set, 'pic.png'), path.join(set, 'Pic.PNG'));
    // ...until the index a rescan makes drops it.
    await sources.rescan(['stable']);
    await settled(sources);
    expect(await sources.resolve('stable', 'songs', segments)).toEqual({
      ok: true,
      filePath: path.join(set, 'Pic.PNG'),
    });
  });
});

/**
 * A disk whose answers to the look at `<folder>/osu!.db` (made once by every
 * detection) follow a plan per folder: answer, wait for a gate, or fail.
 */
function scriptedDisk(): {
  host: Partial<DetectHost>;
  plan: (folder: string, ...steps: ({ wait?: PromiseLike<void>; fail?: boolean } | null)[]) => void;
} {
  const base = nodeDetectHost();
  const plans = new Map<string, ({ wait?: PromiseLike<void>; fail?: boolean } | null)[]>();
  return {
    host: {
      async kind(target) {
        if (path.basename(target) === 'osu!.db') {
          const step = plans.get(path.dirname(target))?.shift();
          if (step?.wait) await step.wait;
          if (step?.fail) throw new Error('EIO');
        }
        return base.kind(target);
      },
    },
    plan(folder, ...steps) {
      plans.set(folder, [...(plans.get(folder) ?? []), ...steps]);
    },
  };
}

describe('LocalSources on a disk that hangs or fails', () => {
  it('drops the old folder at once while the new one is being found', async () => {
    const old = await makeFakeStableInstall(path.join(root, 'old'));
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    await writeFile(path.join(old.root, 'Songs', old.folders.alpha, 'only-old.png'), 'png');
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: old.root });
    await settled(sources);
    const file = [old.folders.alpha, 'only-old.png'];
    expect(await sources.resolve('stable', 'songs', file)).toMatchObject({ ok: true });
    const chosenFound = gate();
    disk.plan(chosen.root, { wait: chosenFound.wait });
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await until(() => chosenFound.arrivals() >= 1, { what: 'the new folder to be looked for' });
    expect(sources.statuses()[0]).toMatchObject({
      mode: 'manual',
      path: null,
      state: 'scanning',
      counts: { beatmapSets: 0, skins: 0, replays: 0 },
    });
    expect(sources.listBeatmapSets('stable')).toEqual([]);
    expect(await sources.resolve('stable', 'songs', file)).toMatchObject({ ok: false });
    chosenFound.release();
    expect(await configured).toMatchObject({ path: chosen.root });
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('never serves the old folder when the new one is not found yet and a rescan fails', async () => {
    const old = await makeFakeStableInstall(path.join(root, 'old'));
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: old.root });
    await settled(sources);
    const chosenFound = gate();
    disk.plan(chosen.root, { wait: chosenFound.wait }, { fail: true });
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await until(() => chosenFound.arrivals() >= 1, { what: 'the new folder to be looked for' });
    await sources.rescan(['stable']);
    expect(sources.statuses()[0]).toMatchObject({ path: null, state: 'error' });
    expect(sources.listBeatmapSets('stable')).toEqual([]);
    chosenFound.release();
    const status = await configured;
    await settled(sources);
    expect(status.path).not.toBe(old.root);
    expect(sources.statuses()[0]?.path).not.toBe(old.root);
    expect(sources.listBeatmapSets('stable')).toEqual([]);
  });

  it('lists nothing of the old folder when finding the new one fails', async () => {
    const old = await makeFakeStableInstall(path.join(root, 'old'));
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: old.root });
    await settled(sources);
    disk.plan(chosen.root, { fail: true });
    const status = await sources.configure({
      source: 'stable',
      mode: 'manual',
      path: chosen.root,
    });
    expect(status).toMatchObject({ path: null, state: 'error', problem: 'unreadable' });
    expect(status.counts.beatmapSets).toBe(0);
    expect(sources.listBeatmapSets('stable')).toEqual([]);
  });

  it('keeps a found folder listed, stale, when a check fails to find it, until the next one', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const listed = sources.listBeatmapSets('stable').length;
    disk.plan(chosen.root, { fail: true });
    await sources.check();
    expect((await settled(sources))[0]).toMatchObject({
      path: chosen.root,
      state: 'stale',
      problem: 'unreadable',
    });
    expect(sources.listBeatmapSets('stable')).toHaveLength(listed);
    await sources.check();
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });

  it('drops a failure of an older detection that ends after a newer one', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const warnings: string[] = [];
    const sources = makeSources(disk.host, { warn: (message) => warnings.push(message) });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const hung = gate();
    disk.plan(chosen.root, { wait: hung.wait, fail: true });
    const check = sources.check();
    await until(() => hung.arrivals() >= 1, { what: "the check's detection to hang" });
    await sources.rescan(['stable']);
    await settled(sources);
    hung.release();
    await check;
    // Give the dropped detection time to end: `idle` does not wait for it.
    await until(
      () => warnings.includes('Finding osu! stable failed (a newer search replaced it).'),
      { what: 'the dropped detection to fail' },
    );
    expect((await settled(sources))[0]).toMatchObject({ state: 'ready' });
    expect(sources.statuses()[0]?.problem).toBeUndefined();
    // Dropped, but still logged, as dropped.
    expect(warnings).toContain('Finding osu! stable failed (a newer search replaced it).');
    expect(warnings).not.toContain('Finding osu! stable failed.');
  });

  it('closes, and answers every request, while a detection hangs', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const hung = gate();
    // The check's detection hangs, and so does the rescan's.
    disk.plan(chosen.root, { wait: hung.wait }, { wait: hung.wait });
    const requests = [sources.check()];
    await until(() => hung.arrivals() >= 1, { what: "the check's detection to hang" });
    requests.push(sources.rescan(['stable']));
    await until(() => hung.arrivals() >= 2, { what: "the rescan's detection to hang" });
    requests.push(sources.check());
    await nextTurn();
    expect(await settlesWithin(sources.close(), 1000)).toBe(true);
    expect(await settlesWithin(Promise.all(requests), 1000)).toBe(true);
    // Closing ended every operation: there is nothing left to wait for.
    expect(await settlesWithin(sources.idle(), 1000)).toBe(true);
    hung.release();
    expect(await settlesWithin(sources.idle(), 1000)).toBe(true);
    expect(sources.statuses()[0]?.state).not.toBe('scanning');
  });

  it('installs nothing a detection finds after closing', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    const hung = gate();
    disk.plan(chosen.root, { wait: hung.wait, fail: true });
    const check = sources.check();
    await until(() => hung.arrivals() >= 1, { what: "the check's detection to hang" });
    await sources.close();
    await check;
    hung.release();
    // Give the detection time to end and fail.
    await quietFor(50);
    expect(sources.statuses()[0]).toMatchObject({ path: chosen.root, state: 'ready' });
    expect(sources.statuses()[0]?.problem).toBeUndefined();
  });

  it('starts no other detection for a check once a rescan has answered it', async () => {
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const base = nodeDetectHost();
    const hung = gate();
    let looks = 0;
    const sources = makeSources({
      async kind(target) {
        if (target === path.join(chosen.root, 'osu!.db')) {
          // Each detection looks for osu!.db once; the second (the first check's) hangs.
          looks++;
          if (looks === 2) await hung.wait;
        }
        return base.kind(target);
      },
    });
    await sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await settled(sources);
    expect(looks).toBe(1);
    const first = sources.check();
    await until(() => looks === 2, { what: "the first check's detection to hang" });
    // Waits for the next detection, which the rescan starts.
    const second = sources.check();
    await nextTurn();
    await sources.rescan(['stable']);
    expect(await settlesWithin(second, 1000)).toBe(true);
    const looksAfterRescan = looks;
    hung.release();
    await first;
    // The released check must not start a detection of its own.
    await quietFor(50);
    await settled(sources);
    expect(looks).toBe(looksAfterRescan);
  });

  it('answers a configuration at once when a newer one replaces it', async () => {
    const first = await makeFakeStableInstall(path.join(root, 'first'));
    const second = await makeFakeStableInstall(path.join(root, 'second'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.start();
    // Finding either folder hangs.
    const hung = gate();
    disk.plan(first.root, { wait: hung.wait });
    disk.plan(second.root, { wait: hung.wait });
    const replaced = sources.configure({ source: 'stable', mode: 'manual', path: first.root });
    await until(() => hung.arrivals() >= 1, {
      what: "the first configuration's detection to hang",
    });
    const latest = sources.configure({ source: 'stable', mode: 'manual', path: second.root });
    // The first is answered by the second taking over, not by its detection.
    expect(await settlesWithin(replaced, 1000)).toBe(true);
    expect(await settlesWithin(latest, 100)).toBe(false);
    hung.release();
    expect(await latest).toMatchObject({ path: second.root });
  });

  it('finds the new folder when a check queued under the old setting runs after it', async () => {
    const old = await makeFakeStableInstall(path.join(root, 'old'));
    const chosen = await makeFakeStableInstall(path.join(root, 'chosen'));
    const disk = scriptedDisk();
    const sources = makeSources(disk.host);
    await sources.configure({ source: 'stable', mode: 'manual', path: old.root });
    await settled(sources);
    const oldHung = gate();
    const chosenHung = gate();
    disk.plan(old.root, { wait: oldHung.wait });
    disk.plan(chosen.root, { wait: chosenHung.wait });
    const checks = [sources.check()];
    await until(() => oldHung.arrivals() >= 1, { what: "the old folder's detection to hang" });
    checks.push(sources.check());
    await nextTurn();
    const configured = sources.configure({ source: 'stable', mode: 'manual', path: chosen.root });
    await until(() => chosenHung.arrivals() >= 1, { what: "the new folder's detection to hang" });
    oldHung.release();
    // Asked under the old setting: answered by the new setting instead.
    expect(await settlesWithin(Promise.all(checks), 1500)).toBe(true);
    chosenHung.release();
    await configured;
    expect((await settled(sources))[0]).toMatchObject({ path: chosen.root, state: 'ready' });
  });
});
