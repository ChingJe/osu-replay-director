import { mkdir, mkdtemp, symlink, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE,
  isInside,
  isInsideReal,
  linkLocalData,
  parseArguments,
  removeLinkedView,
} from '../../../scripts/frame-compare.mjs';

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((f) => rm(f, { recursive: true, force: true })));
});

describe('the arguments of the frame compare script', () => {
  it('default to origin/main and the baseline folder of the local data folder', () => {
    const options = parseArguments([], { ORD_LOCAL_DATA: path.resolve('data') });
    expect(options).toEqual({
      base: DEFAULT_BASE,
      casesDir: path.resolve('data', 'frame-baselines'),
      cases: null,
      workDir: null,
      keep: false,
    });
    expect(DEFAULT_BASE).toBe('origin/main');
  });

  it('take the base, folders, cases and keep flag from the command line', () => {
    const options = parseArguments(
      ['--base', 'main', '--cases-dir', 'c', '--cases', 'a,b', '--work-dir', 'w', '--keep'],
      {},
    );
    expect(options).toEqual({
      base: 'main',
      casesDir: path.resolve('c'),
      cases: 'a,b',
      workDir: path.resolve('w'),
      keep: true,
    });
  });

  it('read the cases and their folder from the environment', () => {
    const options = parseArguments([], { ORD_FRAME_CASES: 'x', ORD_FRAME_CASES_DIR: 'k' });
    expect(options.cases).toBe('x');
    expect(options.casesDir).toBe(path.resolve('k'));
  });

  it('refuse an unknown or incomplete argument', () => {
    expect(() => parseArguments(['--nope', 'x'], {})).toThrow(/Unknown/);
    expect(() => parseArguments(['--base'], {})).toThrow(/incomplete/);
  });
});

describe('the local data view of the frame compare script', () => {
  it('shows every entry but the baseline folder', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ord-link-'));
    folders.push(dir);
    const source = path.join(dir, 'source');
    await mkdir(path.join(source, 'replays'), { recursive: true });
    await mkdir(path.join(source, 'frame-baselines'), { recursive: true });
    await writeFile(path.join(source, 'paths.json'), '{}');
    await writeFile(path.join(source, 'replays', 'a.osr'), 'x');
    await linkLocalData(source, path.join(dir, 'view'));
    expect((await readdir(path.join(dir, 'view'))).sort()).toEqual(['paths.json', 'replays']);
    expect(await readFile(path.join(dir, 'view', 'replays', 'a.osr'), 'utf8')).toBe('x');
  });

  it('skips a link that points nowhere', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ord-link-'));
    folders.push(dir);
    const source = path.join(dir, 'source');
    await mkdir(source);
    await writeFile(path.join(source, 'paths.json'), '{}');
    await symlink(path.join(dir, 'missing'), path.join(source, 'broken'));
    await linkLocalData(source, path.join(dir, 'view'));
    expect(await readdir(path.join(dir, 'view'))).toEqual(['paths.json']);
  });

  it('removes the view without touching what its links point to', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ord-link-'));
    folders.push(dir);
    const source = path.join(dir, 'source');
    await mkdir(path.join(source, 'replays'), { recursive: true });
    await writeFile(path.join(source, 'paths.json'), '{}');
    await writeFile(path.join(source, 'replays', 'a.osr'), 'x');
    const view = path.join(dir, 'view');
    await linkLocalData(source, view);
    await mkdir(path.join(view, 'frame-baselines'));
    await writeFile(path.join(view, 'frame-baselines', 'own.json'), '{}');
    await removeLinkedView(view);
    await expect(stat(view)).rejects.toThrow();
    expect(await readFile(path.join(source, 'paths.json'), 'utf8')).toBe('{}');
    expect(await readFile(path.join(source, 'replays', 'a.osr'), 'utf8')).toBe('x');
  });
});

describe('the folder check of the frame compare script', () => {
  it('knows a folder inside another, and the same folder', () => {
    expect(isInside(path.resolve('a', 'b'), path.resolve('a'))).toBe(true);
    expect(isInside(path.resolve('a'), path.resolve('a'))).toBe(true);
    expect(isInside(path.resolve('ab'), path.resolve('a'))).toBe(false);
    expect(isInside(path.resolve('c'), path.resolve('a'))).toBe(false);
    expect(isInside(path.resolve('a', '..x'), path.resolve('a'))).toBe(true);
    expect(isInside(path.resolve('..x'), path.resolve('a'))).toBe(false);
  });

  it('sees through a link that points into the folder', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ord-link-'));
    folders.push(dir);
    await mkdir(path.join(dir, 'checkout'));
    await symlink(path.join(dir, 'checkout'), path.join(dir, 'alias'), 'junction');
    expect(await isInsideReal(path.join(dir, 'alias'), path.join(dir, 'checkout'))).toBe(true);
    expect(await isInsideReal(dir, path.join(dir, 'checkout'))).toBe(false);
  });
});
