import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runStyleCommand } from '../src/cli/style-commands.ts';
import { removeScratch, sweepStaleScratch } from '../src/cli/style-scratch.ts';

vi.mock('electron', () => ({ BrowserWindow: class {}, protocol: {} }));

const started = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>();
  return { ...original, spawn: (...args: unknown[]) => void started.calls.push(args) };
});

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-scratch-test-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A removal that fails the way Windows does while another process holds a file. */
const busy = async (): Promise<void> => {
  throw Object.assign(new Error('EPERM: operation not permitted, rmdir'), { code: 'EPERM' });
};

describe('removing the scratch folder', () => {
  it('tries a few times, leaves the folder and does not throw when it cannot', async () => {
    let tries = 0;
    const gone = await removeScratch(path.join(root, 'x'), {
      remove: async () => {
        tries += 1;
        await busy();
      },
      tries: 3,
      waitMs: 1,
    });
    expect(gone).toBe(false);
    expect(tries).toBe(3);
  });

  it('stops at the first try that works', async () => {
    let tries = 0;
    const gone = await removeScratch(path.join(root, 'x'), {
      remove: async () => {
        tries += 1;
        if (tries < 2) await busy();
      },
      tries: 5,
      waitMs: 1,
    });
    expect(gone).toBe(true);
    expect(tries).toBe(2);
  });

  it('removes a real folder', async () => {
    const folder = path.join(root, 'scratch');
    await mkdir(path.join(folder, 'Cache'), { recursive: true });
    await writeFile(path.join(folder, 'Cache', 'index'), 'x');
    expect(await removeScratch(folder)).toBe(true);
    await expect(stat(folder)).rejects.toThrow();
  });

  it('sweeps the folders a day old and keeps the newer ones', async () => {
    const old = path.join(root, 'old');
    const fresh = path.join(root, 'fresh');
    await mkdir(old);
    await mkdir(fresh);
    const longAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await utimes(old, longAgo, longAgo);
    sweepStaleScratch(root);
    await expect(stat(old)).rejects.toThrow();
    await expect(stat(fresh)).resolves.toBeDefined();
  });
});

describe('a style command whose scratch folder cannot be removed', () => {
  it('ends with the code of the command, not 1', async () => {
    const codes: number[] = [];
    await runStyleCommand(
      { kind: 'style-check', target: path.join(root, 'no-such-folder'), json: false },
      {
        packaged: false,
        webDist: null,
        builtinStyles: '',
        devServer: null,
        appVersion: 'test',
        settingsDir: path.join(root, 'settings'),
        scratch: path.join(root, 'scratch'),
        removeScratch: busy,
        exit: (code) => codes.push(code),
      },
    );
    // A folder that is not there is wrong arguments (2); the failed removal does not change it.
    expect(codes).toEqual([2]);
  });
});

describe('a style command that ends', () => {
  // A packaged executable cannot run as a plain Node (its RunAsNode fuse is off): started as a
  // helper it would be the whole application again, holding the user's settings folder.
  it('starts no process of its own, and removes its scratch folder', async () => {
    started.calls.length = 0;
    const scratch = path.join(root, 'scratch');
    await mkdir(scratch);
    const codes: number[] = [];
    await runStyleCommand(
      { kind: 'style-check', target: path.join(root, 'no-such-folder'), json: false },
      {
        packaged: true,
        webDist: null,
        builtinStyles: '',
        devServer: null,
        appVersion: 'test',
        settingsDir: path.join(root, 'settings'),
        scratch,
        exit: (code) => codes.push(code),
      },
    );
    expect(codes).toEqual([2]);
    await expect(stat(scratch)).rejects.toThrow();
    expect(started.calls).toEqual([]);
  });
});
