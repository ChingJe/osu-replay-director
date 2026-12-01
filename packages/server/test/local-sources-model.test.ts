import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { LocalSourceStatus } from '@ord/core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { nextTurn, settlesWithin } from '../../../test-support/timing.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import type { DetectHost } from '../src/installs/detect.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { random } from '../../../test-support/random.ts';

// A randomized model test of how the stable folder is found and read while
// settings change, checks and rescans overlap, the sources close, and the
// disk hangs or fails. Each schedule is a seeded random sequence of
// operations against a fake disk: every detection starts by looking at
// osu!.db, and every scan starts by reading the folder; both can answer,
// hang until released, or fail, and the folders can vanish and come back.
// The operations have their own generator, so a seed always makes the same
// operations (printed when an invariant fails), however the faults fall.
//
// ORD_MODEL_SCHEDULES and ORD_MODEL_FIRST_SEED run more or other schedules.

const SCHEDULES = Number(process.env.ORD_MODEL_SCHEDULES ?? 300);
const FIRST_SEED = Number(process.env.ORD_MODEL_FIRST_SEED ?? 1);
const STEPS = 14;

/** Runs before every scan reads its folder (see {@link FakeDisk.beforeScan}). */
const scanHook = vi.hoisted(() => ({ before: null as ((root: string) => Promise<void>) | null }));

/** Hears the settings file being written (see {@link FakeDisk.writesStarted}). */
const writeHook = vi.hoisted(() => ({
  started: () => {},
  ended: () => {},
}));

vi.mock('../src/installs/settings.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/installs/settings.ts')>();
  return {
    ...original,
    writeLocalSourceSettings: async (
      ...args: Parameters<typeof original.writeLocalSourceSettings>
    ) => {
      writeHook.started();
      await original.writeLocalSourceSettings(...args);
      writeHook.ended();
    },
  };
});

vi.mock('../src/installs/stable/stable-index.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/installs/stable/stable-index.ts')>();
  return {
    ...original,
    scanStable: async (...args: Parameters<typeof original.scanStable>) => {
      await scanHook.before?.(args[0].root);
      return original.scanStable(...args);
    },
  };
});

let root: string;
/** Two real stable folders, shared by the schedules; B has one more set. */
let folderA: string;
let folderB: string;
/** The ids of the sets each folder lists, sorted and joined. */
const listed = new Map<string, string>();

const idsOf = (sources: LocalSources): string =>
  sources
    .listBeatmapSets('stable')
    .map((set) => set.id)
    .sort()
    .join('\n');

beforeAll(async () => {
  root = await makeTempRoot();
  folderA = (await makeFakeStableInstall(path.join(root, 'A'))).root;
  folderB = (await makeFakeStableInstall(path.join(root, 'B'))).root;
  const onlyInB = path.join(folderB, 'Songs', '9 Other Artist - Only In B');
  await mkdir(onlyInB, { recursive: true });
  await writeFile(
    path.join(onlyInB, 'delta.osu'),
    sampleOsuFile({ title: 'Delta', version: 'Normal' }),
  );
  const sources = new LocalSources({
    settingsFile: path.join(root, 'lists', 'settings.json'),
    cacheDir: path.join(root, 'lists', 'cache'),
    helper: null,
    host: { ...nodeDetectHost(), env: {}, homedir: root, queryRegistry: async () => null },
  });
  for (const folder of [folderA, folderB]) {
    await sources.configure({ source: 'stable', mode: 'manual', path: folder });
    await sources.idle();
    listed.set(folder, idsOf(sources));
  }
  await sources.close();
  expect(listed.get(folderA)).not.toBe(listed.get(folderB));
});

afterAll(async () => {
  scanHook.before = null;
  await removeTempRoot(root);
});

type Fault = 'answer' | 'hang' | 'fail';

/** The fake disk of one schedule. */
class FakeDisk {
  readonly hidden = new Set<string>();
  /** Faults are paused while the model waits for everything to settle. */
  paused = false;
  closed = false;
  detectionStarts = 0;
  detectionStartsAfterClose = 0;
  scanStartsAfterClose = 0;
  /** Writes of the settings file started and ended. */
  writesStarted = 0;
  writesEnded = 0;
  /** A failed detection was installed, and no detection started since. */
  failureInstalled = false;
  /** The same, and no configuration ended since (the model clears it then). */
  failureShown = false;
  /** Broken invariants seen inside the fake (where throwing would be swallowed). */
  readonly violations: string[] = [];
  private readonly hangs: (() => void)[] = [];
  private readonly base = nodeDetectHost();
  private readonly roots: readonly string[];
  private readonly fault: () => number;

  constructor(roots: readonly string[], fault: () => number) {
    this.roots = roots;
    this.fault = fault;
  }

  host(home: string): DetectHost {
    return {
      ...this.base,
      env: {},
      homedir: home,
      queryRegistry: async () => null,
      kind: async (target) => {
        const folder = this.rootOf(target);
        if (folder !== null && target === path.join(folder, 'osu!.db')) {
          // Every detection of a folder starts by looking at its osu!.db.
          this.detectionStarts++;
          if (this.closed) this.detectionStartsAfterClose++;
          this.failureInstalled = false;
          this.failureShown = false;
          await this.apply(this.roll(0.2, 0.1));
        }
        if (folder !== null && this.hidden.has(folder)) return null;
        return this.base.kind(target);
      },
    };
  }

  /** Hears the log: a failed detection that is installed. */
  warn(message: string): void {
    if (message === 'Finding osu! stable failed.') {
      this.failureInstalled = true;
      this.failureShown = true;
    }
  }

  /** Before a scan reads `folder`. */
  async beforeScan(folder: string): Promise<void> {
    if (this.closed) this.scanStartsAfterClose++;
    if (this.failureInstalled) {
      this.violations.push(`a scan read ${folder} after a failed detection`);
    }
    await this.apply(this.roll(0.08, 0.05));
    if (this.hidden.has(folder)) {
      throw Object.assign(new Error(`ENOENT: ${folder}`), { code: 'ENOENT' });
    }
  }

  get pendingHangs(): number {
    return this.hangs.length;
  }

  releaseOne(pick: number): void {
    const [release] = this.hangs.splice(Math.floor(pick * this.hangs.length), 1);
    release?.();
  }

  /** Releases every hang, in an order drawn from `order`. */
  releaseAll(order: () => number): void {
    const all = this.hangs.splice(0);
    while (all.length > 0) all.splice(Math.floor(order() * all.length), 1)[0]?.();
  }

  private rootOf(target: string): string | null {
    return (
      this.roots.find((folder) => target === folder || target.startsWith(folder + path.sep)) ?? null
    );
  }

  private roll(hang: number, fail: number): Fault {
    if (this.paused) return 'answer';
    const roll = this.fault();
    return roll < hang ? 'hang' : roll < hang + fail ? 'fail' : 'answer';
  }

  private async apply(fault: Fault): Promise<void> {
    if (fault === 'hang') await new Promise<void>((resolve) => this.hangs.push(resolve));
    if (fault === 'fail') throw new Error('EIO');
  }
}

/**
 * How long the calls of a schedule may take to end once the disk answers. Quick in practice (a
 * few milliseconds), but not bounded by the code under test alone: on Windows a settings write
 * whose rename is refused because the target is in use (a scanner, an indexer) is retried for up
 * to about two seconds, and the writes of one file are queued, so a few configurations in a row
 * under a long lock take longer than any short deadline. This is only a limit for a call that
 * never ends, so it is far above that.
 */
const SETTLE_MS = 60_000;

const settle = (promises: Promise<unknown>[], ms: number): Promise<boolean> =>
  settlesWithin(Promise.allSettled(promises), ms);

/** When each folder was hidden or shown, on the model's clock. */
class Visibility {
  private readonly events: { at: number; folder: string; hidden: boolean }[] = [];

  record(at: number, folder: string, hidden: boolean): void {
    this.events.push({ at, folder, hidden });
  }

  /** Whether `folder` was hidden (or shown, for `hidden` false) at some time in [from, to]. */
  during(folder: string, hidden: boolean, from: number, to: number): boolean {
    let state = false;
    for (const event of this.events) {
      if (event.folder !== folder) continue;
      if (event.at <= from) state = event.hidden;
      else if (event.at <= to && event.hidden === hidden) return true;
    }
    return state === hidden;
  }
}

/** How many times a status showed a partial listing (a first scan that listed some sets). */
let partialListings = 0;

it(`keeps the invariants over ${SCHEDULES} random schedules`, async () => {
  // How the schedules ended, to make sure they cover every kind of ending.
  const endings = new Map<string, number>();
  for (let seed = FIRST_SEED; seed < FIRST_SEED + SCHEDULES; seed++) {
    const ending = await runSchedule(seed);
    endings.set(ending, (endings.get(ending) ?? 0) + 1);
  }
  // The schedules do reach the partial listing the loosened invariant below is for.
  expect(partialListings).toBeGreaterThan(0);
  for (const kind of ['closed', 'off', 'notFound', 'ready', 'overlapsCache']) {
    expect(endings.get(kind) ?? 0, kind).toBeGreaterThan(SCHEDULES / 30);
  }
}, 600_000);

type Target = 'off' | 'A' | 'B' | 'cache';

async function runSchedule(seed: number): Promise<string> {
  const next = random(seed);
  const dir = path.join(root, `schedule-${seed}`);
  // A folder that holds the cache folder: found, but refused.
  await mkdir(path.join(dir, 'Songs'), { recursive: true });
  const folderOf = (target: Target): string | null =>
    target === 'off' ? null : target === 'A' ? folderA : target === 'B' ? folderB : dir;
  const disk = new FakeDisk([folderA, folderB, dir], random(seed * 7919 + 13));
  // The order hangs are released in when the model settles: a generator of
  // its own, since how many there are depends on timing.
  const releaseOrder = random(seed * 104_729 + 7);
  scanHook.before = (folder) => disk.beforeScan(folder);
  writeHook.started = () => disk.writesStarted++;
  writeHook.ended = () => disk.writesEnded++;
  const settingsFile = path.join(dir, 'settings.json');
  /** Broken invariants seen by the listeners (where throwing would be swallowed). */
  const heard: string[] = [];
  /** The stable sets as the last change of the lists told them. */
  let told = '';
  const sources: LocalSources = new LocalSources({
    settingsFile,
    cacheDir: path.join(dir, 'cache'),
    helper: null,
    host: disk.host(path.join(dir, 'home')),
    warn: (message) => disk.warn(message),
    onStatus: (statuses) => {
      const problem = countsProblem(statuses[0]!);
      if (problem !== null) heard.push(`told ${problem}`);
    },
    onChange: (kinds) => {
      if (kinds.includes('songs')) told = idsOf(sources);
    },
  });
  const log: string[] = [];
  const where = (): string => `seed ${seed}: ${log.join(', ')}`;
  const calls: Promise<unknown>[] = [];
  let callsEnded = 0;
  /** Keeps a call to wait for; its failure is reported when the model settles. */
  const track = (call: Promise<unknown>): void => {
    call.then(
      () => callsEnded++,
      () => callsEnded++,
    );
    calls.push(call);
  };
  /** What is still going on, for the message of a call that does not end. */
  const unsettled = (): string =>
    `${calls.length - callsEnded} of ${calls.length} calls under way, ` +
    `${disk.writesStarted - disk.writesEnded} settings writes under way, ` +
    `${disk.pendingHangs} hangs held`;
  /** Advanced at every operation; the fake's folders change only then. */
  let clock = 0;
  const visibility = new Visibility();
  /** Raised by every configuration asked for. */
  let epoch = 0;
  let pendingConfigurations = 0;
  // The folders that may be shown: that of the last configuration done, and
  // those of the ones still under way.
  const configurations: { folder: string | null; done: boolean }[] = [];
  /** The last configuration asked for before closing, and its write of the settings. */
  let latest: { entry: { done: boolean }; write: number } | null = null;
  let configurationsBeforeClose = 0;
  let writesAtClose = 0;
  let shownMayBe = new Set<string | null>([null]);
  let target: Target = 'off';
  let songsPath: string | null = null;
  let closed = false;
  let closedSnapshot: Promise<string> | null = null;
  const snapshot = async (): Promise<string> => {
    const settings = await readFile(settingsFile, 'utf-8').catch(() => null);
    return JSON.stringify({ status: sources.statuses()[0], settings });
  };

  /** Why a status shows the counts of another folder than its own, if it does. */
  const countsProblem = (status: LocalSourceStatus): string | null => {
    const own = status.path === null ? undefined : listed.get(status.path);
    const count = own === undefined ? 0 : own.split('\n').length;
    const shown = status.counts.beatmapSets;
    // A first scan (the installation has no index yet) lists the sets found so far.
    const partial = status.state === 'scanning' && status.scannedAt === null && shown <= count;
    return shown === 0 || shown === count || partial
      ? null
      : `${shown} sets with ${JSON.stringify(status)}`;
  };

  /** A returned status reflects a detection that started after the request. */
  const expectFresh = (status: LocalSourceStatus, from: number, folder: string | null): void => {
    const to = clock;
    const what = `${where()}: answer to the request at ${from} (now ${to}): ${JSON.stringify(status)}`;
    if (folder === null) {
      expect(status, what).toMatchObject({ path: null, state: 'off' });
    } else if (folder === dir) {
      expect([null, dir], what).toContain(status.path);
    } else {
      expect([null, folder], what).toContain(status.path);
      // Found (a failure keeps the folder found before, unread).
      if (status.path === folder && status.problem !== 'unreadable')
        expect(visibility.during(folder, false, from, to), what).toBe(true);
      if (status.state === 'notFound') {
        expect(visibility.during(folder, true, from, to), what).toBe(true);
      }
    }
  };

  /** Tracks a check or rescan, and checks its answer when the setting stayed the same. */
  const request = (name: string, call: () => Promise<LocalSourceStatus[]>): void => {
    const from = clock;
    const asked = epoch;
    const steady = pendingConfigurations === 0;
    const folder = folderOf(target);
    log.push(name);
    track(
      call().then((statuses) => {
        if (steady && asked === epoch && !closed) expectFresh(statuses[0]!, from, folder);
      }),
    );
  };

  const configure = (to: Target): void => {
    const from = clock;
    const asked = ++epoch;
    const folder = folderOf(to);
    const withSongs = folder !== null && folder !== dir && next() < 0.3;
    log.push(`configure ${to}${withSongs ? ' with Songs' : ''}`);
    const wasClosed = closed;
    if (!closed) {
      target = to;
      songsPath = withSongs ? path.join(folder, 'Songs') : null;
    }
    const entry = { folder, done: false };
    // Refused once closed: it never chooses a folder.
    if (!closed) {
      configurations.push(entry);
      latest = { entry, write: ++configurationsBeforeClose };
    }
    pendingConfigurations++;
    const configured = sources.configure(
      folder === null
        ? { source: 'stable', mode: 'off' }
        : withSongs
          ? {
              source: 'stable',
              mode: 'manual',
              path: folder,
              songsPath: path.join(folder, 'Songs'),
            }
          : { source: 'stable', mode: 'manual', path: folder },
    );
    track(
      configured.then(
        (status) => {
          entry.done = true;
          pendingConfigurations--;
          disk.failureShown = false;
          expect(wasClosed, `${where()}: a configuration after closing was taken`).toBe(false);
          // Never answered with the folder of another setting (that of a
          // newer one, whose detection must not answer it).
          if (status.path !== null) expect(status.path, where()).toBe(folder);
          if (asked === epoch && !closed) {
            expect(status.mode, where()).toBe(folder === null ? 'off' : 'manual');
            expectFresh(status, from, folder);
          }
        },
        (error: unknown) => {
          entry.done = true;
          pendingConfigurations--;
          disk.failureShown = false;
          // Refused: it chose no folder.
          const index = configurations.indexOf(entry);
          if (index >= 0) configurations.splice(index, 1);
          shownMayBe.add(null);
          // Only refused once closed (also while it waited).
          expect(closed, `${where()}: ${String(error)}`).toBe(true);
          expect(error, where()).toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
        },
      ),
    );
  };

  const close = (): void => {
    log.push('close');
    closed = true;
    disk.closed = true;
    writesAtClose = disk.writesStarted;
    const closing = sources.close();
    closedSnapshot = closing.then(snapshot);
    track(closing);
  };

  /** The invariants that hold at every moment. */
  const expectSound = (): void => {
    for (const entry of configurations) shownMayBe.add(entry.folder);
    if (configurations.length > 0 && configurations.every((entry) => entry.done)) {
      shownMayBe = new Set([null, configurations.at(-1)!.folder]);
      configurations.length = 0;
    }
    const [status] = sources.statuses() as [LocalSourceStatus];
    const sets = sources.listBeatmapSets('stable').length;
    const what = `${where()}: ${JSON.stringify(status)}, ${sets} sets`;
    expect(disk.violations, what).toEqual([]);
    expect(heard, what).toEqual([]);
    // Nothing comes from a folder other than one a configuration chose.
    expect(shownMayBe.has(status.path), what).toBe(true);
    if (sets > 0) expect([folderA, folderB], what).toContain(status.path);
    // What is listed and counted is that folder's, never an older one's. While a scan runs it
    // may be only part of the folder's sets (the ones found so far).
    const firstScan = status.state === 'scanning' && status.scannedAt === null;
    if (sets > 0 && !firstScan) {
      expect(idsOf(sources), what).toBe(listed.get(status.path!));
    } else if (sets > 0) {
      partialListings++;
      const all = new Set(listed.get(status.path!)!.split('\n'));
      for (const id of idsOf(sources).split('\n')) expect(all.has(id), what).toBe(true);
    }
    expect(countsProblem(status), what).toBeNull();
    // Once the latest setting is taken up, it shows a scan, and nothing,
    // until its folder is found (its configuration is answered then).
    if (latest !== null && !closed && !latest.entry.done && disk.writesEnded >= latest.write) {
      expect(status, what).toMatchObject({ path: null, state: 'scanning' });
      expect(sets, what).toBe(0);
    }
    // A folder that holds the cache folder is never listed.
    if (status.path === dir) expect(sets, what).toBe(0);
    // Stale shows an index; an error lists nothing.
    if (status.state === 'stale') expect(sets, what).toBeGreaterThan(0);
    if (status.state === 'error') expect(sets, what).toBe(0);
    if (status.state === 'ready') expect(sets, what).toBeGreaterThan(0);
    // A failed detection stays shown until another detection or setting.
    if (disk.failureShown && pendingConfigurations === 0) {
      expect(status.problem, what).toBe('unreadable');
      expect(['stale', 'error'], what).toContain(status.state);
    }
  };

  /**
   * Releases every hang without new faults and waits for everything; the
   * faults come back afterwards unless `faultsAfter` is false.
   */
  const settleAll = async (faultsAfter = true): Promise<void> => {
    disk.paused = true;
    disk.releaseAll(releaseOrder);
    expect(await settle(calls, SETTLE_MS), `${where()}: the calls settle (${unsettled()})`).toBe(
      true,
    );
    // A call that failed (or whose answer broke an invariant).
    for (const result of await Promise.allSettled(calls)) {
      if (result.status === 'rejected') throw result.reason;
    }
    expect(await settle([sources.idle()], SETTLE_MS), `${where()}: idle settles`).toBe(true);
    expectSound();
    // The page, told of every change of the lists, shows what is listed.
    // (Closing forgets a partial listing without telling anyone: nothing listens any more.)
    if (!closed) expect(told, `${where()}: lists told`).toBe(idsOf(sources));
    if (!closed) expect(sources.statuses()[0]?.state, where()).not.toBe('scanning');
    disk.paused = !faultsAfter;
  };

  /**
   * Ends what a schedule that broke an invariant leaves running (hangs, queued writes, scans), so
   * that a failure shows as itself and not as a folder that cannot be removed.
   */
  const drain = async (): Promise<void> => {
    disk.paused = true;
    disk.releaseAll(releaseOrder);
    await settle([...calls, sources.close()], SETTLE_MS);
  };

  try {
    // Off at first (the default looks for osu! in the usual folders).
    configure('off');
    for (let step = 0; step < STEPS; step++) {
      clock++;
      const roll = next();
      const pick = next();
      if (roll < 0.22) {
        configure(pick < 0.15 ? 'off' : pick < 0.25 ? 'cache' : pick < 0.62 ? 'A' : 'B');
      } else if (roll < 0.4) {
        request('check', () => sources.check());
      } else if (roll < 0.52) {
        request('rescan', () => sources.rescan(['stable']));
      } else if (roll < 0.66) {
        log.push('release');
        disk.releaseOne(pick);
      } else if (roll < 0.8) {
        const folder = pick < 0.5 ? folderA : folderB;
        const hide = !disk.hidden.has(folder);
        log.push(`${hide ? 'hide' : 'show'} ${pick < 0.5 ? 'A' : 'B'}`);
        if (hide) disk.hidden.add(folder);
        else disk.hidden.delete(folder);
        visibility.record(clock, folder, hide);
      } else if (roll < 0.85) {
        log.push('settle');
        await settleAll();
      } else if (roll < 0.9 && !closed) {
        close();
      } else {
        log.push('nothing');
      }
      // A short pause: a few turns of the event loop, or up to 15.
      if (next() < 0.9) {
        for (let i = Math.floor(next() * 4); i >= 0; i--) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      } else {
        for (let turns = Math.floor(next() * 16); turns > 0; turns--) await nextTurn();
      }
      expectSound();
    }

    // From here on the disk is healthy.
    await settleAll(false);
    let ending = 'closed';
    if (!closed) {
      // A last check on a healthy disk shows the setting's real state.
      clock++;
      log.push('final check');
      const [status] = (await sources.check()) as [LocalSourceStatus];
      await sources.idle();
      const folder = folderOf(target);
      const sets = sources.listBeatmapSets('stable').length;
      const what = `${where()}: ${JSON.stringify(status)}`;
      if (folder === null) {
        ending = 'off';
        expect(status, what).toMatchObject({ mode: 'off', state: 'off', path: null });
      } else if (folder === dir) {
        ending = 'overlapsCache';
        expect(status, what).toMatchObject({ path: dir, state: 'error', problem: 'overlapsCache' });
        expect(sets, what).toBe(0);
      } else if (disk.hidden.has(folder)) {
        ending = 'notFound';
        expect(status, what).toMatchObject({ path: null, state: 'notFound' });
      } else {
        ending = 'ready';
        expect(sources.statuses()[0], what).toMatchObject({
          path: folder,
          state: 'ready',
          songsPath,
        });
        expect(sources.statuses()[0]?.problem, what).toBeUndefined();
        expect(sets, what).toBeGreaterThan(0);
      }
      close();
      await settleAll(false);
    }

    // Once closed, nothing is found, read or saved any more, whatever is asked.
    const before = await closedSnapshot!;
    const detections = disk.detectionStarts;
    clock++;
    request('check after closing', () => sources.check());
    request('rescan after closing', () => sources.rescan(['stable']));
    configure('A');
    await settleAll(false);
    expect(await snapshot(), `${where()}: changed after closing`).toBe(before);
    // Only a write already under way when closing may end afterwards.
    expect(disk.writesStarted, `${where()}: settings written after closing`).toBe(writesAtClose);
    expect(sources.statuses()[0]?.state, where()).not.toBe('scanning');
    expect(disk.detectionStarts, `${where()}: detections after closing`).toBe(detections);
    expect(disk.detectionStartsAfterClose, `${where()}: detections after closing`).toBe(0);
    expect(disk.scanStartsAfterClose, `${where()}: scans after closing`).toBe(0);
    return ending;
  } finally {
    await drain();
  }
}
