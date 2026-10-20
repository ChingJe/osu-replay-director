import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import type { FakeStableInstall } from '../../../test-support/stable-install.ts';
import { scanStable } from '../src/installs/stable/stable-index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** Reads of files named `osu!.db` fail as on Windows while stable writes it, `busyReads` times. */
const busy = vi.hoisted(() => ({ reads: 0, busyReads: 0, code: 'EBUSY' }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  const readFile = (async (...args: Parameters<typeof original.readFile>) => {
    if (String(args[0]).endsWith('osu!.db')) {
      busy.reads++;
      if (busy.reads <= busy.busyReads) {
        throw Object.assign(new Error('resource busy or locked'), { code: busy.code });
      }
    }
    return original.readFile(...args);
  }) as typeof original.readFile;
  return { ...original, default: { ...original, readFile }, readFile };
});

let root: string;
let install: FakeStableInstall;

beforeEach(async () => {
  root = await makeTempRoot();
  install = await makeFakeStableInstall(path.join(root, 'osu!'));
  busy.reads = 0;
  busy.busyReads = 0;
  busy.code = 'EBUSY';
});

afterEach(async () => {
  await removeTempRoot(root);
});

const scan = (force: boolean) =>
  scanStable({
    root: install.root,
    cacheDir: path.join(root, 'cache'),
    force,
    busyRetryDelayMs: 1,
  });

describe('scanStable while stable holds osu!.db', () => {
  it('retries a locked osu!.db', async () => {
    busy.busyReads = 3;
    const { problem, report } = await scan(false);
    expect(problem).toBeNull();
    expect(report.osuDb.status).toBe('read');
    expect(busy.reads).toBe(4);
  });

  it('keeps the cached sets when osu!.db stays locked', async () => {
    const first = await scan(false);
    busy.reads = 0;
    busy.busyReads = 100;
    const { index, problem, report } = await scan(true);
    expect(problem).toBe('busy');
    expect(report.osuDb.status).toBe('busy');
    expect(busy.reads).toBe(4);
    expect(index.listBeatmapSets()).toEqual(first.index.listBeatmapSets());
  });

  it('scans every folder when osu!.db stays locked and nothing is cached', async () => {
    busy.busyReads = 100;
    const { index, problem } = await scan(false);
    expect(problem).toBe('busy');
    expect(index.listBeatmapSets().map((set) => set.title)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  describe.each([
    { platform: 'win32', busyOnEperm: true },
    { platform: 'linux', busyOnEperm: false },
  ] as const)('EPERM on $platform', ({ platform, busyOnEperm }) => {
    const realPlatform = process.platform;
    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: platform, configurable: true });
    });
    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
    });

    it(busyOnEperm ? 'is a locked file, retried' : 'is a real error, not retried', async () => {
      busy.code = 'EPERM';
      busy.busyReads = 100;
      const { problem, report } = await scan(false);
      expect(busy.reads).toBe(busyOnEperm ? 4 : 1);
      expect(problem).toBe(busyOnEperm ? 'busy' : null);
      expect(report.osuDb.status).toBe(busyOnEperm ? 'busy' : 'unreadable');
    });
  });
});
