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
} {
  let applied = 0;
  let started!: (request: ScanRequest) => void;
  const scanStarted = new Promise<ScanRequest>((resolve) => (started = resolve));
  let ended!: (outcome: ScanOutcome) => void;
  const scanEnded = new Promise<ScanOutcome>((resolve) => (ended = resolve));
  const adapter: SourceAdapter = {
    source: 'stable',
    items: null,
    configured: (settings) => settings,
    statusDetails: () => ({}),
    detect: async () => folder,
    readFolders: (at) => [at],
    readCached: async () => ({ scannedAt: null, apply: () => {} }),
    scan: (request) => {
      started(request);
      return scanEnded;
    },
    prepareRescan: () => {},
    forget: () => {},
  };
  const endScan = (outcome: ScanOutcome): void =>
    ended({ ...outcome, apply: () => void applied++ });
  return { adapter, applied: () => applied, scanStarted, endScan };
}

function makeEntry(adapter: SourceAdapter): SourceEntry {
  const settings: LocalSourceSettings = { stable: { mode: 'auto' }, lazer: { mode: 'off' } };
  return new SourceEntry(adapter, {
    cacheDir: path.join(root, 'cache'),
    warn: () => {},
    settings: () => settings,
    closed: () => false,
    indexChanged: () => [],
    emitStatus: () => {},
    emitChange: () => {},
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
});
