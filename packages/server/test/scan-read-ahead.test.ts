// The three scan loops that read several files at once (stable's replays, stable's Songs
// folders, lazer's replays) must give exactly what one read at a time gives: the same results in
// the same order, the same cache maps with their keys in the same order, the same warnings and
// the same progress. The file system calls here wait a random number of event loop turns, so
// reads finish out of order. Each loop is compared with itself run one read at a time, and what
// it reports (warnings, progress and partial sets, in the order they come) is compared with what
// a loop reading one file at a time reports for the files written here.

import { mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazerHash } from '../../../test-support/lazer-install.ts';
import { osrFile } from '../../../test-support/osr.ts';
import { sampleOsuFile } from '../../../test-support/osu-file.ts';
import { random } from '../../../test-support/random.ts';
import type { Rng } from '../../../test-support/random.ts';
import { lazerFilePath } from '../src/installs/lazer/lazer-index.ts';
import type { LazerScore } from '../src/installs/lazer/lazer-index.ts';
import { readLazerReplays } from '../src/installs/lazer/lazer-replays.ts';
import type { LazerReplaysOptions } from '../src/installs/lazer/lazer-replays.ts';
import type { ScanProgress } from '../src/installs/scan-progress.ts';
import type { CachedReplay, ScannedFolder } from '../src/installs/stable/stable-cache.ts';
import { indexReplays } from '../src/installs/stable/stable-replays.ts';
import type { ReplaysOptions } from '../src/installs/stable/stable-replays.ts';
import { indexSongs, listSongs } from '../src/installs/stable/stable-songs.ts';
import type { SongsListing } from '../src/installs/stable/stable-songs.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/**
 * While `rng` is set, `stat`, `readdir`, `readFile` and `open` wait 0 to 5 event loop turns
 * first, so reads started together finish in a random order. `inFlight` counts those calls
 * under way (its peak shows that reads overlapped) and `openHandles` the files opened and not
 * closed yet. While `gate` is set, a call on its path first waits for `gate.opened`.
 */
const slow = vi.hoisted(() => ({
  rng: null as (() => number) | null,
  inFlight: 0,
  peak: 0,
  openHandles: 0,
  gate: null as { path: string; opened: Promise<void>; reached: boolean } | null,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  const turn = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));
  const delayed =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const gate = slow.gate;
      if (gate !== null && args[0] === gate.path) {
        gate.reached = true;
        await gate.opened;
      }
      const rng = slow.rng;
      if (rng === null) return call(...args);
      slow.inFlight++;
      slow.peak = Math.max(slow.peak, slow.inFlight);
      try {
        for (let turns = Math.floor(rng() * 6); turns > 0; turns--) await turn();
        return await call(...args);
      } finally {
        slow.inFlight--;
      }
    };
  const openTracked = async (
    ...args: Parameters<typeof original.open>
  ): ReturnType<typeof original.open> => {
    const handle = await original.open(...args);
    slow.openHandles++;
    const close = handle.close.bind(handle);
    handle.close = async () => {
      slow.openHandles--;
      return close();
    };
    return handle;
  };
  const replaced = {
    stat: delayed(original.stat) as typeof original.stat,
    readdir: delayed(original.readdir) as typeof original.readdir,
    readFile: delayed(original.readFile) as typeof original.readFile,
    open: delayed(openTracked) as typeof original.open,
  };
  return { ...original, ...replaced, default: { ...original, ...replaced } };
});

let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
  slow.rng = null;
  slow.inFlight = 0;
  slow.peak = 0;
  slow.openHandles = 0;
  slow.gate = null;
});

afterEach(async () => {
  slow.rng = null;
  slow.gate = null;
  await removeTempRoot(root);
});

/** One thing a loop reported, in the order it came. */
type Heard =
  | { kind: 'warn'; message: string; error: string }
  | { kind: 'progress'; done: number; total: number }
  | { kind: 'offer'; folders: string[] };

/** One log of everything a loop reports, as it comes: warnings, progress and offered sets. */
function listeners(): {
  heard: Heard[];
  warn: (message: string, error?: unknown) => void;
  onProgress: (report: ScanProgress) => void;
  onSets: (sets: readonly { folder: string }[]) => void;
} {
  const heard: Heard[] = [];
  return {
    heard,
    warn: (message, error) =>
      heard.push({
        kind: 'warn',
        message,
        error: error instanceof Error ? error.message : String(error),
      }),
    onProgress: (report) =>
      heard.push({ kind: 'progress', done: report.done, total: report.total }),
    onSets: (sets) => heard.push({ kind: 'offer', folders: sets.map((set) => set.folder) }),
  };
}

/** The warnings in `heard`. */
const warnings = (heard: readonly Heard[]): string[] =>
  heard.flatMap((event) => (event.kind === 'warn' ? [event.message] : []));

/** `heard` as one line per event, without the warnings' errors, to compare with expectations. */
const outline = (heard: readonly Heard[]): string[] =>
  heard.map((event) =>
    event.kind === 'warn'
      ? `warn ${event.message}`
      : event.kind === 'progress'
        ? `progress ${event.done}/${event.total}`
        : `offer ${event.folders.join(' | ')}`,
  );

/**
 * The outline a loop that handles one item at a time reports: progress 0 first, then for each
 * item, whatever `before` gives for it (its warning, say) and its progress.
 */
function expectedOutline<T>(items: readonly T[], before: (item: T) => string[]): string[] {
  const total = items.length;
  const lines = [`progress 0/${total}`];
  for (const [index, item] of items.entries()) {
    lines.push(...before(item), `progress ${index + 1}/${total}`);
  }
  return lines;
}

/**
 * Holds every file system call on `file` until the loop has reported progress `done` (that is,
 * until it handled every item before the last one); then aborts `controller` one event loop
 * turn later, while the call waits for that read, and lets the read go on.
 */
function abortDuringRead(
  file: string,
  done: number,
  controller: AbortController,
  reason: Error,
): { onProgress: (report: ScanProgress) => void; reachedAtAbort: () => boolean | null } {
  let open!: () => void;
  const gate = {
    path: file,
    opened: new Promise<void>((resolve) => {
      open = resolve;
    }),
    reached: false,
  };
  slow.gate = gate;
  let reachedAtAbort: boolean | null = null;
  return {
    onProgress: (report) => {
      if (report.done !== done) return;
      setImmediate(() => {
        reachedAtAbort = gate.reached;
        controller.abort(reason);
        open();
      });
    },
    reachedAtAbort: () => reachedAtAbort,
  };
}

/** Runs `scan` with random file system delays drawn from `seed`; answers the peak of calls at once. */
async function withDelays<T>(
  seed: number,
  scan: () => Promise<T>,
): Promise<{ value: T; peak: number }> {
  const rng: Rng = random(seed);
  slow.rng = rng;
  slow.peak = 0;
  try {
    const value = await scan();
    return { value, peak: slow.peak };
  } finally {
    slow.rng = null;
  }
}

describe('stable replays read several at once', () => {
  const warning = (relPath: string): string =>
    `The replay "${relPath}" could not be read and was left out.`;

  /**
   * Writes about forty replay files of every kind; answers their sorted relative paths and those
   * of the files that cannot be read (and are reported).
   */
  async function writeReplays(): Promise<{ relPaths: string[]; broken: Set<string> }> {
    const rng = random(7);
    const relPaths: string[] = [];
    const broken = new Set<string>();
    const put = async (relPath: string, data: Uint8Array): Promise<void> => {
      await mkdir(path.join(root, path.dirname(relPath)), { recursive: true });
      await writeFile(path.join(root, relPath), data);
      relPaths.push(relPath);
    };
    for (let i = 0; i < 36; i++) {
      const folder = i % 3 === 0 ? 'Replays' : 'Data/r';
      // Every eighth file is cut short (mode 0, then nothing); every sixth is of another mode.
      const data =
        i % 8 === 5
          ? new Uint8Array([0, 1, 2, i])
          : osrFile({
              mode: i % 6 === 1 ? 1 : 0,
              score: i,
              // Several replays share a time, so the tie-break by id is used too.
              timestamp: Date.UTC(2026, 0, 1 + (i % 9)),
              // Sizes vary a lot, so reads take different times.
              frames: Array.from({ length: Math.floor(rng() * 400) }, (_, f) => ({
                time: f * 16,
                x: f % 512,
                y: f % 384,
                buttons: 0,
              })),
            });
      const relPath = `${folder}/r${String(i).padStart(2, '0')}.osr`;
      await put(relPath, data);
      if (i % 8 === 5) broken.add(relPath);
      // The same replay in the other folder too: the first file in path order is kept.
      if (i % 7 === 0) {
        await put(`Replays/copy-${i}.osr`, data);
        if (i % 8 === 5) broken.add(`Replays/copy-${i}.osr`);
      }
    }
    // A name that cannot be served on every platform counts as unreadable without a warning.
    await put('Data/r/aux.osr', osrFile({ score: 99 }));
    // Larger than the limit used below.
    await put('Data/r/huge.osr', new Uint8Array(30_000));
    broken.add('Data/r/huge.osr');
    return { relPaths: relPaths.sort(), broken };
  }

  /** What one read at a time reports: each broken file's warning right before its progress. */
  const expectedReports = (relPaths: readonly string[], broken: ReadonlySet<string>): string[] =>
    expectedOutline(relPaths, (relPath) =>
      broken.has(relPath) ? [`warn ${warning(relPath)}`] : [],
    );

  async function run(
    relPaths: readonly string[],
    options: Partial<ReplaysOptions>,
    concurrency: number,
    seed: number,
  ) {
    const { heard, ...listen } = listeners();
    const { value, peak } = await withDelays(seed, () =>
      indexReplays({
        root,
        relPaths,
        cached: new Map(),
        verify: false,
        maxReplayBytes: 20_000,
        warn: listen.warn,
        onProgress: listen.onProgress,
        readConcurrency: concurrency,
        ...options,
      }),
    );
    return { ...value, keys: [...value.files.keys()], heard, peak };
  }

  it('gives what one read at a time gives, without and with a cache', async () => {
    const { relPaths, broken } = await writeReplays();
    const expected = expectedReports(relPaths, broken);
    const one = await run(relPaths, {}, 1, 1);
    // Every kind of file is there, so the comparison covers every branch.
    expect(one.counts.readNow).toBe(relPaths.length - one.counts.unreadable);
    expect(warnings(one.heard).some((message) => message.includes('huge.osr'))).toBe(true);
    expect(one.counts.duplicates).toBeGreaterThan(0);
    expect(one.counts.otherModes).toBeGreaterThan(0);
    expect(one.counts.unreadable).toBe(broken.size + 1);
    expect(outline(one.heard)).toEqual(expected);
    for (const seed of [2, 3, 4]) {
      const many = await run(relPaths, {}, 4, seed);
      expect(many.peak).toBeGreaterThan(1);
      expect(outline(many.heard)).toEqual(expected);
      expect(many).toEqual({ ...one, peak: many.peak });
    }

    // Again with the cache: some files changed since, and every cached one is checked.
    const cached: ReadonlyMap<string, CachedReplay> = one.files;
    for (const relPath of relPaths.filter((_, i) => i % 5 === 0)) {
      await utimes(path.join(root, relPath), new Date(2030, 0, 1), new Date(2030, 0, 1));
    }
    const verified = await run(relPaths, { cached, verify: true }, 1, 5);
    expect(verified.counts.readNow).toBeGreaterThan(0);
    expect(verified.counts.readNow).toBeLessThan(one.counts.readNow);
    expect(outline(verified.heard)).toEqual(expected);
    const many = await run(relPaths, { cached, verify: true }, 4, 6);
    expect(outline(many.heard)).toEqual(expected);
    expect(many).toEqual({ ...verified, peak: many.peak });
    const trusted = await run(relPaths, { cached }, 1, 7);
    const trustedMany = await run(relPaths, { cached }, 4, 8);
    expect(outline(trustedMany.heard)).toEqual(expected);
    expect(trustedMany).toMatchObject({
      replays: trusted.replays,
      keys: trusted.keys,
      counts: trusted.counts,
      heard: trusted.heard,
    });
  });

  it('when cancelled, rejects with the reason after the same reports, leaving no file open', async () => {
    const { relPaths } = await writeReplays();
    const reason = new Error('cancelled');
    for (const concurrency of [1, 4]) {
      const controller = new AbortController();
      const { heard, ...listen } = listeners();
      const scanning = withDelays(9, () =>
        indexReplays({
          root,
          relPaths,
          cached: new Map(),
          verify: false,
          maxReplayBytes: 20_000,
          signal: controller.signal,
          warn: listen.warn,
          onProgress: (report) => {
            listen.onProgress(report);
            if (report.done === 10) controller.abort(reason);
          },
          readConcurrency: concurrency,
        }),
      );
      await expect(scanning).rejects.toBe(reason);
      // Nothing it started is still running once it has ended.
      expect(slow.inFlight).toBe(0);
      expect(slow.openHandles).toBe(0);
      expect(heard.flatMap((event) => (event.kind === 'progress' ? [event.done] : []))).toEqual([
        ...Array(11).keys(),
      ]);
    }
  });

  it("when cancelled during the last file's read, ends as one read at a time does: with every file", async () => {
    const { relPaths } = await writeReplays();
    const whole = await run(relPaths, {}, 1, 1);
    const reason = new Error('cancelled');
    for (const concurrency of [1, 4]) {
      const controller = new AbortController();
      const { heard, ...listen } = listeners();
      const abort = abortDuringRead(
        path.join(root, relPaths.at(-1)!),
        relPaths.length - 1,
        controller,
        reason,
      );
      const { value } = await withDelays(10, () =>
        indexReplays({
          root,
          relPaths,
          cached: new Map(),
          verify: false,
          maxReplayBytes: 20_000,
          signal: controller.signal,
          warn: listen.warn,
          onProgress: (report) => {
            listen.onProgress(report);
            abort.onProgress(report);
          },
          readConcurrency: concurrency,
        }),
      );
      expect(abort.reachedAtAbort()).toBe(true);
      expect(controller.signal.aborted).toBe(true);
      expect({ ...value, keys: [...value.files.keys()], heard }).toEqual({
        replays: whole.replays,
        files: whole.files,
        counts: whole.counts,
        keys: whole.keys,
        heard: whole.heard,
      });
      expect(slow.openHandles).toBe(0);
    }
  });
});

describe('stable Songs folders read several at once', () => {
  const songsPath = (): string => path.join(root, 'Songs');

  /** What a folder holds, as written. */
  type FolderKind = 'set' | 'noSet' | 'gone';

  /**
   * Writes thirty folders of every kind; answers the listing, taken before two of them go, and
   * what each folder holds.
   */
  async function writeSongs(): Promise<{ listing: SongsListing; kinds: Map<string, FolderKind> }> {
    const rng = random(11);
    const kinds = new Map<string, FolderKind>();
    for (let i = 0; i < 30; i++) {
      const folder = `${100 + i} Artist - Song ${i}`;
      const dir = path.join(songsPath(), folder);
      await mkdir(dir, { recursive: true });
      kinds.set(folder, 'noSet');
      if (i % 10 === 3) {
        await writeFile(path.join(dir, 'notes.txt'), 'no beatmap here');
      } else if (i % 10 === 7) {
        // Every .osu in a sub-folder: not supported, counted as nested.
        await mkdir(path.join(dir, 'inner'));
        await writeFile(path.join(dir, 'inner', 'x.osu'), sampleOsuFile());
      } else {
        // From one to six difficulties, so folders take different times to scan.
        const count = 1 + Math.floor(rng() * 6);
        for (let d = 0; d < count; d++) {
          const mode = rng() < 0.1 ? 3 : 0;
          await writeFile(
            path.join(dir, `Song ${i} [${d}].osu`),
            sampleOsuFile({ version: `Diff ${d}`, title: `Song ${i}`, mode }),
          );
          // Only osu!standard difficulties make a set.
          if (mode === 0) kinds.set(folder, 'set');
        }
      }
    }
    const listing = await listSongs(songsPath());
    expect(listing).not.toBeNull();
    // Deleted after the listing was taken: these cannot be read.
    for (const folder of listing!.folders.filter((_, i) => i % 13 === 4)) {
      await rm(path.join(songsPath(), folder), { recursive: true });
      kinds.set(folder, 'gone');
    }
    expect(listing!.folders.toSorted()).toEqual([...kinds.keys()].toSorted());
    return { listing: listing!, kinds };
  }

  /**
   * What one folder at a time reports, offering between every two folders: before each folder,
   * the sets of the folders before it (none while there are none); then the folder's warning
   * when it cannot be read, and its progress.
   */
  function expectedReports(listing: SongsListing, kinds: ReadonlyMap<string, FolderKind>) {
    const found: string[] = [];
    return expectedOutline(listing.folders, (folder) => {
      const lines = found.length > 0 ? [`offer ${found.join(' | ')}`] : [];
      const kind = kinds.get(folder);
      if (kind === 'gone') {
        lines.push(`warn The beatmap folder "${folder}" could not be read and was left out.`);
      } else if (kind === 'set') {
        found.push(folder);
      }
      return lines;
    });
  }

  async function run(
    listing: SongsListing,
    cached: ReadonlyMap<string, ScannedFolder>,
    concurrency: number,
    seed: number,
  ) {
    const { heard, ...listen } = listeners();
    const { value, peak } = await withDelays(seed, () =>
      indexSongs({
        songsPath: songsPath(),
        listing,
        osuDbSets: null,
        cached,
        warn: listen.warn,
        onProgress: listen.onProgress,
        // Offered between every two folders, so the offers can be compared one by one.
        partialIntervalMs: 0,
        onSets: listen.onSets,
        readConcurrency: concurrency,
      }),
    );
    return { ...value, keys: [...value.scanned.keys()], heard, peak };
  }

  it('gives what one folder at a time gives, without and with a cache', async () => {
    const { listing, kinds } = await writeSongs();
    const expected = expectedReports(listing, kinds);
    const one = await run(listing, new Map(), 1, 1);
    expect(one.counts.unreadable).toBe(warnings(one.heard).length);
    expect(one.counts.unreadable).toBeGreaterThan(0);
    expect(one.counts.withoutBeatmaps).toBeGreaterThan(one.counts.nested);
    expect(one.counts.nested).toBeGreaterThan(0);
    expect(one.sets.map((set) => set.folder)).toEqual(
      listing.folders.filter((folder) => kinds.get(folder) === 'set'),
    );
    expect(outline(one.heard)).toEqual(expected);
    for (const seed of [2, 3, 4]) {
      const many = await run(listing, new Map(), 4, seed);
      expect(many.peak).toBeGreaterThan(1);
      expect(outline(many.heard)).toEqual(expected);
      expect(many).toEqual({ ...one, peak: many.peak });
    }

    // Again with the cache: a few folders changed since and are scanned again.
    for (const folder of listing.folders.filter((_, i) => i % 6 === 1)) {
      await utimes(path.join(songsPath(), folder), new Date(2030, 0, 1), new Date(2030, 0, 1));
    }
    const again = await run(listing, one.scanned, 1, 5);
    expect(again.counts.scannedNow).toBeGreaterThan(0);
    expect(again.counts.scannedNow).toBeLessThan(one.counts.scannedNow);
    expect(outline(again.heard)).toEqual(expected);
    const many = await run(listing, one.scanned, 4, 6);
    expect(outline(many.heard)).toEqual(expected);
    expect(many).toEqual({ ...again, peak: many.peak });
  });

  it("when cancelled during the last folder's read, ends as one folder at a time does: with every folder", async () => {
    const { listing } = await writeSongs();
    const whole = await run(listing, new Map(), 1, 1);
    const reason = new Error('cancelled');
    const total = listing.folders.length;
    for (const concurrency of [1, 4]) {
      const controller = new AbortController();
      const { heard, ...listen } = listeners();
      const abort = abortDuringRead(
        path.join(songsPath(), listing.folders.at(-1)!),
        total - 1,
        controller,
        reason,
      );
      const { value } = await withDelays(11, () =>
        indexSongs({
          songsPath: songsPath(),
          listing,
          osuDbSets: null,
          cached: new Map(),
          signal: controller.signal,
          warn: listen.warn,
          onProgress: (report) => {
            listen.onProgress(report);
            abort.onProgress(report);
          },
          partialIntervalMs: 0,
          onSets: listen.onSets,
          readConcurrency: concurrency,
        }),
      );
      expect(abort.reachedAtAbort()).toBe(true);
      expect(controller.signal.aborted).toBe(true);
      expect({ ...value, keys: [...value.scanned.keys()], heard }).toEqual({
        sets: whole.sets,
        scanned: whole.scanned,
        counts: whole.counts,
        keys: whole.keys,
        heard: whole.heard,
      });
    }
  });
});

describe('lazer replays read several at once', () => {
  const dataRoot = (): string => path.join(root, 'lazer');

  /**
   * Writes the replay files of about thirty scores of every kind into lazer's `files/`; answers
   * the scores, the late file (not written yet) and the hashes of the files that are not replays.
   */
  async function writeScores(): Promise<{
    scores: LazerScore[];
    late: Uint8Array;
    broken: Set<string>;
  }> {
    const rng = random(13);
    const scores: LazerScore[] = [];
    const broken = new Set<string>();
    const put = async (data: Uint8Array): Promise<string> => {
      const hash = lazerHash(data);
      const file = lazerFilePath(dataRoot(), hash);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data);
      return hash;
    };
    for (let i = 0; i < 30; i++) {
      // Every seventh file is not a replay; every fourth header names no beatmap (lazer's
      // link stands in).
      const data =
        i % 7 === 2
          ? new Uint8Array([9, 9, i])
          : osrFile({
              score: i,
              beatmapMd5: i % 4 === 1 ? null : 'a'.repeat(32),
              frames: Array.from({ length: Math.floor(rng() * 400) }, (_, f) => ({
                time: f * 16,
                x: 1,
                y: 1,
                buttons: 0,
              })),
            });
      const hash = await put(data);
      if (i % 7 === 2) broken.add(hash);
      scores.push({ hash, fileName: `score-${i}.osr`, beatmapMd5: 'b'.repeat(32) });
      // Two scores sharing one file.
      if (i % 9 === 0) scores.push({ hash, fileName: `again-${i}.osr`, beatmapMd5: null });
    }
    // A score whose file is missing until later.
    const late = osrFile({ score: 77 });
    scores.push({ hash: lazerHash(late), fileName: 'late.osr', beatmapMd5: null });
    return { scores, late, broken };
  }

  /**
   * What one read at a time reports: a file that cannot be read is warned about right before its
   * progress, once until it is read again, and not at all when it was reported before; with
   * `cacheOnly`, no file is read, so nothing is warned about.
   */
  function expectedReports(
    scores: readonly LazerScore[],
    unreadable: ReadonlySet<string>,
    reportedBefore: ReadonlySet<string>,
    cacheOnly: boolean,
  ): string[] {
    const reported = new Set(reportedBefore);
    return expectedOutline(scores, (score) => {
      if (cacheOnly) return [];
      if (!unreadable.has(score.hash)) {
        reported.delete(score.hash);
        return [];
      }
      if (reported.has(score.hash)) return [];
      reported.add(score.hash);
      return [`warn The lazer replay "${score.fileName}" could not be read and was left out.`];
    });
  }

  async function run(
    options: Pick<LazerReplaysOptions, 'scores' | 'cacheDir'> & Partial<LazerReplaysOptions>,
    concurrency: number,
    seed: number,
  ) {
    const { heard, ...listen } = listeners();
    const reported = new Set(options.reported);
    const { value, peak } = await withDelays(seed, () =>
      readLazerReplays({
        root: dataRoot(),
        maxReplayBytes: 1024 * 1024,
        warn: listen.warn,
        readConcurrency: concurrency,
        ...options,
        onProgress: (report) => {
          listen.onProgress(report);
          options.onProgress?.(report);
        },
        reported,
      }),
    );
    const cache = await readFile(path.join(options.cacheDir, 'replays.json'), 'utf-8').catch(
      () => null,
    );
    return {
      replays: [...value.replays],
      unreadable: value.unreadable,
      reported: [...reported],
      cache,
      heard,
      peak,
    };
  }

  it('gives what one read at a time gives, with and without a cache', async () => {
    const { scores, late, broken } = await writeScores();
    const lateHash = lazerHash(late);
    const expected = expectedReports(scores, new Set([...broken, lateHash]), new Set(), false);
    const one = await run({ scores, cacheDir: path.join(root, 'cache-1') }, 1, 1);
    expect(one.unreadable).toBeGreaterThan(1);
    expect(warnings(one.heard).length).toBe(one.reported.length);
    expect(one.cache).not.toBeNull();
    expect(outline(one.heard)).toEqual(expected);
    for (const seed of [2, 3, 4]) {
      const many = await run({ scores, cacheDir: path.join(root, `cache-${seed}`) }, 4, seed);
      expect(many.peak).toBeGreaterThan(1);
      expect(outline(many.heard)).toEqual(expected);
      expect(many).toEqual({ ...one, peak: many.peak });
    }

    // Again on the cache of the first run: the late file is there now, and one broken file was
    // already reported (it is not reported again).
    const file = lazerFilePath(dataRoot(), lazerHash(late));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, late);
    const reported = new Set(one.reported.slice(0, 1));
    const cacheText = one.cache!;
    const again = async (concurrency: number, seed: number, cacheOnly: boolean) => {
      const cacheDir = path.join(root, `again-${concurrency}-${seed}-${cacheOnly}`);
      await mkdir(cacheDir, { recursive: true });
      await writeFile(path.join(cacheDir, 'replays.json'), cacheText);
      return run({ scores, cacheDir, reported, cacheOnly }, concurrency, seed);
    };
    const oneAgain = await again(1, 5, false);
    expect(oneAgain.unreadable).toBe(one.unreadable - 1);
    expect(warnings(oneAgain.heard).length).toBe(warnings(one.heard).length - 2);
    const expectedAgain = expectedReports(scores, broken, reported, false);
    expect(outline(oneAgain.heard)).toEqual(expectedAgain);
    const manyAgain = await again(4, 6, false);
    expect(outline(manyAgain.heard)).toEqual(expectedAgain);
    expect(manyAgain).toEqual({ ...oneAgain, peak: expect.any(Number) });
    const cacheOnly = await again(1, 7, true);
    expect(warnings(cacheOnly.heard)).toEqual([]);
    const expectedCacheOnly = expectedReports(scores, broken, reported, true);
    expect(outline(cacheOnly.heard)).toEqual(expectedCacheOnly);
    const manyCacheOnly = await again(4, 8, true);
    expect(outline(manyCacheOnly.heard)).toEqual(expectedCacheOnly);
    expect(manyCacheOnly).toEqual({ ...cacheOnly, peak: expect.any(Number) });
  });

  it("when cancelled during the last score's read, ends as one read at a time does: with every score", async () => {
    const { scores } = await writeScores();
    // The last score's file is the one that is missing until later.
    const whole = await run({ scores, cacheDir: path.join(root, 'cache-whole') }, 1, 1);
    const reason = new Error('cancelled');
    for (const concurrency of [1, 4]) {
      const controller = new AbortController();
      const abort = abortDuringRead(
        lazerFilePath(dataRoot(), scores.at(-1)!.hash),
        scores.length - 1,
        controller,
        reason,
      );
      const cancelled = await run(
        {
          scores,
          cacheDir: path.join(root, `cache-cancelled-${concurrency}`),
          signal: controller.signal,
          onProgress: abort.onProgress,
        },
        concurrency,
        12,
      );
      expect(abort.reachedAtAbort()).toBe(true);
      expect(controller.signal.aborted).toBe(true);
      expect(cancelled).toEqual({ ...whole, peak: cancelled.peak });
    }
  });
});
