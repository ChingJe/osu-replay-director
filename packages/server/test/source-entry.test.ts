import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LocalSourceSettings } from '../src/installs/settings.ts';
import type { ScanOutcome, ScanRequest, SourceAdapter } from '../src/installs/source-adapter.ts';
import { SourceEntry } from '../src/installs/source-entry.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'install');
  await mkdir(folder);
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** An adapter whose scans end only when the test says so, with the outcome it gives. */
function stubAdapter(): {
  adapter: SourceAdapter;
  applied: () => number;
  scanStarted: Promise<ScanRequest>;
  endScan: (outcome: ScanOutcome) => void;
  failScan: (error: Error) => void;
  forgotten: () => number;
} {
  let forgotten = 0;
  let applied = 0;
  let started!: (request: ScanRequest) => void;
  const scanStarted = new Promise<ScanRequest>((resolve) => (started = resolve));
  let ended!: (outcome: ScanOutcome) => void;
  let failed!: (error: Error) => void;
  const scanEnded = new Promise<ScanOutcome>((resolve, reject) => {
    ended = resolve;
    failed = reject;
  });
  const adapter: SourceAdapter = {
    source: 'stable',
    items: null,
    configured: (settings) => settings,
    statusDetails: () => ({}),
    detect: async () => folder,
    readFolders: (at) => [at],
    readCached: async () => ({ scannedAt: null, apply: () => {} }),
    cachedSkins: async () => new Map(),
    skinThere: async () => false,
    scan: (request) => {
      started(request);
      return scanEnded;
    },
    prepareRescan: () => {},
    forget: () => void forgotten++,
  };
  const endScan = (outcome: ScanOutcome): void =>
    ended({ ...outcome, apply: () => void applied++ });
  return {
    adapter,
    applied: () => applied,
    scanStarted,
    endScan,
    failScan: (error) => failed(error),
    forgotten: () => forgotten,
  };
}

function makeEntry(adapter: SourceAdapter, changes: string[] = []): SourceEntry {
  const settings: LocalSourceSettings = { stable: { mode: 'auto' }, lazer: { mode: 'off' } };
  return new SourceEntry(adapter, {
    cacheDir: path.join(root, 'cache'),
    warn: () => {},
    settings: () => settings,
    closed: () => false,
    indexChanged: () => ['songs'],
    folderChanged: () => {},
    emitStatus: () => {},
    emitChange: (kinds) => changes.push(kinds.join()),
    emitProgress: () => {},
  });
}

const ready: ScanOutcome = { problem: null, scannedAt: 1, state: 'ready', apply: () => {} };

describe('SourceEntry', () => {
  it('applies what a scan read', async () => {
    const stub = stubAdapter();
    const entry = makeEntry(stub.adapter);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    await stub.scanStarted;
    stub.endScan(ready);
    await entry.scans;
    expect(stub.applied()).toBe(1);
    expect(entry.shownState()).toBe('ready');
  });

  it('does not apply a scan that resolves after it was cancelled', async () => {
    const stub = stubAdapter();
    const entry = makeEntry(stub.adapter);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    const request = await stub.scanStarted;
    entry.close();
    expect(request.signal.aborted).toBe(true);
    // The adapter did not notice the cancellation and resolves anyway.
    stub.endScan(ready);
    await entry.scans;
    expect(stub.applied()).toBe(0);
    expect(entry.shownState()).toBe('notFound');
  });

  it('lists a partial index while the scan goes on, when there is no index yet', async () => {
    const stub = stubAdapter();
    const changes: string[] = [];
    const entry = makeEntry(stub.adapter, changes);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    const request = await stub.scanStarted;
    const before = changes.length;
    let listed = 0;
    request.partial?.(() => void listed++);
    request.partial?.(() => void listed++);
    expect(listed).toBe(2);
    expect(changes.slice(before)).toEqual(['songs', 'songs']);
    expect(entry.shownState()).toBe('scanning');
    stub.endScan(ready);
    await entry.scans;
    expect(stub.applied()).toBe(1);
  });

  it('keeps the index it has instead of listing a partial one', async () => {
    const stub = stubAdapter();
    const changes: string[] = [];
    const entry = makeEntry(stub.adapter, changes);
    expect(await entry.redetect()).toBe(true);
    // The installation is listed already (from the cache, say).
    Object.assign(stub.adapter, { items: {} });
    entry.schedule(true);
    const request = await stub.scanStarted;
    const before = changes.length;
    let listed = 0;
    request.partial?.(() => void listed++);
    expect(listed).toBe(0);
    expect(changes.slice(before)).toEqual([]);
    stub.endScan(ready);
    await entry.scans;
  });

  it('drops a partial index offered after the scan was cancelled', async () => {
    const stub = stubAdapter();
    const entry = makeEntry(stub.adapter);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    const request = await stub.scanStarted;
    entry.close();
    let listed = 0;
    request.partial?.(() => void listed++);
    expect(listed).toBe(0);
    stub.endScan(ready);
    await entry.scans;
  });

  it('forgets a partial index when the entry is closed during the scan, telling no one', async () => {
    const stub = stubAdapter();
    const changes: string[] = [];
    const entry = makeEntry(stub.adapter, changes);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    const request = await stub.scanStarted;
    request.partial?.(() => {});
    const forgotten = stub.forgotten();
    const announced = changes.length;
    entry.close();
    expect(stub.forgotten()).toBe(forgotten + 1);
    // Closed: the listeners are not told any more.
    expect(changes.length).toBe(announced);
    stub.endScan(ready);
    await entry.scans;
  });

  it('shows a scan that fails after a partial index as an error, not a stale index', async () => {
    const stub = stubAdapter();
    const entry = makeEntry(stub.adapter);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    const request = await stub.scanStarted;
    // Listing the partial index gives the adapter items; forgetting it takes them away.
    request.partial?.(() => Object.assign(stub.adapter, { items: {} }));
    const forgotten = stub.forgotten();
    stub.adapter.forget = () => Object.assign(stub.adapter, { items: null });
    stub.failScan(new Error('unreadable'));
    await entry.scans;
    expect(stub.adapter.items).toBeNull();
    expect(stub.forgotten()).toBe(forgotten);
    expect(entry.shownState()).toBe('error');
  });

  it('keeps a partial index listed until the rescan that replaced its scan ends', async () => {
    const stub = stubAdapter();
    const entry = makeEntry(stub.adapter);
    expect(await entry.redetect()).toBe(true);
    entry.schedule(false);
    const first = await stub.scanStarted;
    first.partial?.(() => Object.assign(stub.adapter, { items: {} }));
    const forgotten = stub.forgotten();
    // A rescan the user asked for replaces the scan that listed the partial index.
    entry.schedule(true);
    expect(first.signal.aborted).toBe(true);
    expect(entry.shownState()).toBe('scanning');
    expect(stub.adapter.items).not.toBeNull();
    expect(stub.forgotten()).toBe(forgotten);
    stub.endScan(ready);
    await entry.scans;
    // Only the outcome of the rescan was applied.
    expect(stub.applied()).toBe(1);
    expect(entry.shownState()).toBe('ready');
  });
});
