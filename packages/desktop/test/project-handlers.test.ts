import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectService } from '@ord/server';
import { createDispatcher } from '../src/dispatcher.ts';
import type { IpcHandlers } from '../src/dispatcher.ts';
import { createProjectHandlers } from '../src/project-handlers.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-project-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const META = {
  title: 'Artist - Song [Hard]',
  subtitle: 'Replay by someone',
  beatmapMd5: 'a'.repeat(32),
};
const hex = (n: number): string => n.toString(16).padStart(32, '0');
const replayKey = (n: number): string => `replay:${hex(n)}`;
const KEY = replayKey(0xabc);

function setup() {
  const changes: number[] = [];
  const warnings: string[] = [];
  const projects = new ProjectService({
    assets: {} as never,
    library: {} as never,
    resolveFile: async () => null,
    appVersion: '0.0.0-test',
    libraryDir: () => root,
    onChange: () => changes.push(1),
    warn: (message) => warnings.push(message),
  });
  const trashed: string[] = [];
  const trashItem = vi.fn(async (file: string) => {
    trashed.push(file);
    await rm(file, { force: true });
  });
  const handlers = createProjectHandlers({
    projects,
    trashItem,
    showOpenDialog: async () => [],
    showSaveDialog: async () => null,
    emit: () => {},
  });
  return {
    handlers,
    projects,
    changes,
    warnings,
    trashed,
    dispatch: createDispatcher(handlers as IpcHandlers),
  };
}

describe('project files', () => {
  it('keep a project under its key, whole, in the library’s projects folder', async () => {
    const { handlers } = setup();
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'missing' });
    await handlers['projects.save']({
      key: KEY,
      meta: META,
      project: { layout: [1, 2], text: 'x\ny' },
    });
    const got = await handlers['projects.get']({ key: KEY });
    expect(got).toMatchObject({
      status: 'ok',
      project: { layout: [1, 2], text: 'x\ny' },
      meta: META,
    });
    const files = await readdir(path.join(root, 'projects'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{32}\.json$/);
    // One JSON document, the facts it is listed by on the first line.
    const text = await readFile(path.join(root, 'projects', files[0]!), 'utf-8');
    expect(JSON.parse(text)).toMatchObject({ key: KEY, project: { layout: [1, 2] } });
    expect(text.split('\n')[0]).toContain('"title":"Artist - Song [Hard]"');
  });

  it('are as many as the user makes: none is dropped', async () => {
    const { handlers } = setup();
    for (let i = 0; i < 120; i++) {
      await handlers['projects.save']({ key: replayKey(i), meta: META, project: { i } });
    }
    expect(await handlers['projects.list']({})).toHaveLength(120);
    expect(await handlers['projects.get']({ key: replayKey(0) })).toMatchObject({
      status: 'ok',
      project: { i: 0 },
    });
  });

  it('are listed with what the list shows, the most recently saved first', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ key: replayKey(1), meta: META, project: {} });
    await handlers['projects.save']({
      key: `auto:${hex(2)}`,
      meta: { title: 'B', subtitle: 'Auto', beatmapMd5: null },
      project: {},
    });
    const old = new Date(Date.now() - 100_000);
    const { utimes } = await import('node:fs/promises');
    const list = await handlers['projects.list']({});
    await utimes(
      path.join(root, 'projects', `${list.find((p) => p.kind === 'replay')!.id}.json`),
      old,
      old,
    );
    const again = await handlers['projects.list']({});
    expect(again.map((entry) => [entry.kind, entry.title, entry.damaged])).toEqual([
      ['auto', 'B', false],
      ['replay', META.title, false],
    ]);
    expect(again[1]).toMatchObject({
      key: replayKey(1),
      subtitle: META.subtitle,
      beatmapMd5: META.beatmapMd5,
    });
    expect(again[1]!.bytes).toBeGreaterThan(0);
  });

  it('that are damaged affect only themselves: they are set aside and listed as damaged', async () => {
    const { handlers, warnings } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    await handlers['projects.save']({
      key: replayKey(3),
      meta: META,
      project: { b: 2 },
    });
    const list = await handlers['projects.list']({});
    const mine = list.find((entry) => entry.key === KEY)!;
    const file = path.join(root, 'projects', `${mine.id}.json`);
    await writeFile(file, '{"format":"x"');
    const broken = (await handlers['projects.list']({})).find((entry) => entry.id === mine.id)!;
    expect(broken).toMatchObject({ damaged: true, key: null });
    expect(await handlers['projects.get']({ key: replayKey(3) })).toMatchObject({
      status: 'ok',
      project: { b: 2 },
    });
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'damaged' });
    expect(warnings.some((w) => w.includes('set aside'))).toBe(true);
    // Set aside, not lost; and a new project takes its place.
    expect(await readFile(`${file}.damaged`, 'utf-8')).toBe('{"format":"x"');
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'missing' });
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 3 } });
    expect(await handlers['projects.get']({ key: KEY })).toMatchObject({ project: { a: 3 } });
  });

  it('set a damaged file aside without overwriting one set aside before', async () => {
    const { handlers } = setup();
    const file = async () => {
      const [mine] = await handlers['projects.list']({});
      return path.join(root, 'projects', `${mine!.id}.json`);
    };
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    const first = await file();
    await writeFile(first, 'first damage');
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'damaged' });
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 2 } });
    await writeFile(first, 'second damage');
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'damaged' });
    expect(await readFile(`${first}.damaged`, 'utf-8')).toBe('first damage');
    expect(await readFile(`${first}.damaged-2`, 'utf-8')).toBe('second damage');
  });

  it('are left where they are by a reader that only peeks', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    const [mine] = await handlers['projects.list']({});
    const file = path.join(root, 'projects', `${mine!.id}.json`);
    await writeFile(file, 'broken');
    expect(await handlers['projects.get']({ key: KEY, peek: true })).toEqual({ status: 'damaged' });
    expect(await readFile(file, 'utf-8')).toBe('broken');
    expect(await readdir(path.join(root, 'projects'))).toEqual([path.basename(file)]);
  });

  it('are set aside when the page asks, with the name they were kept as', async () => {
    const { handlers } = setup();
    expect(await handlers['projects.setAside']({ key: KEY })).toEqual({ fileName: null });
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    const { fileName } = await handlers['projects.setAside']({ key: KEY });
    expect(fileName).toMatch(/^[0-9a-f]{32}\.json\.damaged$/);
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'missing' });
    expect(await readdir(path.join(root, 'projects'))).toEqual([fileName]);
  });

  it('tell the page the list changed when one is saved', async () => {
    const { handlers, changes } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: {} });
    expect(changes).toHaveLength(1);
  });

  it('lose the temporary files a crash left only once they are a day old', async () => {
    const { handlers, projects: projectService } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: {} });
    const [mine] = await handlers['projects.list']({});
    const folder = path.join(root, 'projects');
    const id = mine!.id;
    const old = path.join(folder, `${id}.json.0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.tmp`);
    const fresh = path.join(folder, `${id}.json.1f1f1f1f-1f1f-4f1f-8f1f-1f1f1f1f1f1f.tmp`);
    const other = path.join(folder, 'notes.txt');
    for (const file of [old, fresh, other]) await writeFile(file, 'x');
    const { utimes } = await import('node:fs/promises');
    const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await utimes(old, longAgo, longAgo);
    await utimes(other, longAgo, longAgo);
    await projectService.removeStaleTemporaries();
    expect((await readdir(folder)).sort()).toEqual(
      [`${id}.json`, path.basename(fresh), 'notes.txt'].sort(),
    );
  });

  it('are not read from a file that holds another key or format', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    const [mine] = await handlers['projects.list']({});
    const file = path.join(root, 'projects', `${mine!.id}.json`);
    const text = await readFile(file, 'utf-8');
    await writeFile(file, text.replace('"version":1', '"version":2'));
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'damaged' });
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    await writeFile(file, text.replace(KEY, replayKey(4)));
    expect(await handlers['projects.get']({ key: KEY })).toEqual({ status: 'damaged' });
  });

  it('go to the trash when deleted, and tell the page the list changed', async () => {
    const { handlers, trashed, changes } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: {} });
    const [entry] = await handlers['projects.list']({});
    changes.length = 0;
    await handlers['projects.delete']({ id: entry!.id });
    expect(trashed).toEqual([path.join(root, 'projects', `${entry!.id}.json`)]);
    expect(await handlers['projects.list']({})).toEqual([]);
    expect(changes).toHaveLength(1);
    await expect(handlers['projects.delete']({ id: entry!.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('tell why a project could not be written, keep the old file, and write again later', async () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return;
    const { handlers } = setup();
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 1 } });
    const folder = path.join(root, 'projects');
    await chmod(folder, 0o555);
    try {
      await expect(
        handlers['projects.save']({ key: KEY, meta: META, project: { a: 2 } }),
      ).rejects.toMatchObject({ code: 'WRITE_FAILED' });
    } finally {
      await chmod(folder, 0o755);
    }
    expect(await handlers['projects.get']({ key: KEY })).toMatchObject({ project: { a: 1 } });
    expect((await readdir(folder)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    await handlers['projects.save']({ key: KEY, meta: META, project: { a: 2 } });
    expect(await handlers['projects.get']({ key: KEY })).toMatchObject({ project: { a: 2 } });
  });

  it('are not exported with a file packed twice, one that is not a hash, or too many', async () => {
    const { dispatch } = setup();
    const id = 'a'.repeat(32);
    const code = async (assets: unknown, replay: unknown = true) => {
      const result = await dispatch('projects.exportFile', {
        id,
        pack: { assets, replay, beatmapSet: false },
      });
      return result.ok ? 'ok' : result.error.code;
    };
    const hash = (c: string) => c.repeat(64);
    // Distinct hashes pass the shape check (the service then answers for the project).
    expect(await code([hash('b'), hash('c')])).not.toBe('BAD_REQUEST');
    expect(await code([hash('b'), hash('b')])).toBe('BAD_REQUEST');
    expect(await code(['not-a-hash'])).toBe('BAD_REQUEST');
    expect(await code([hash('B')])).toBe('BAD_REQUEST');
    expect(await code('b'.repeat(64))).toBe('BAD_REQUEST');
    expect(
      await code(Array.from({ length: 101 }, (_, i) => i.toString(16).padStart(64, '0'))),
    ).toBe('BAD_REQUEST');
    expect(await code([], 'yes')).toBe('BAD_REQUEST');
  });

  it('are refused by the dispatcher when the request is not what the channel takes', async () => {
    const { dispatch } = setup();
    const code = async (
      channel: 'projects.get' | 'projects.save' | 'projects.delete',
      request: unknown,
    ) => {
      const result = await dispatch(channel, request);
      return result.ok ? 'ok' : result.error.code;
    };
    expect(await code('projects.get', { key: 'nonsense' })).toBe('BAD_REQUEST');
    expect(await code('projects.get', { key: 'replay:' })).toBe('BAD_REQUEST');
    expect(await code('projects.get', { key: 'replay:imported:abc' })).toBe('BAD_REQUEST');
    expect(await code('projects.delete', { id: '../x' })).toBe('BAD_REQUEST');
    expect(await code('projects.delete', { id: 'g'.repeat(32) })).toBe('BAD_REQUEST');
    for (const project of [[], 'text', { f: () => 1 }, { n: Number.NaN }]) {
      expect(await code('projects.save', { key: KEY, meta: META, project })).toBe('BAD_REQUEST');
    }
    expect(
      await code('projects.save', { key: KEY, meta: { ...META, beatmapMd5: 'xyz' }, project: {} }),
    ).toBe('BAD_REQUEST');
    expect(await code('projects.save', { key: KEY, meta: { title: 'x' }, project: {} })).toBe(
      'BAD_REQUEST',
    );
  });

  it('are found by the hashes their files hold, and cannot be forgotten by a file that cannot be read', async () => {
    const root2 = path.join(root, 'lib');
    await mkdir(root2);
    const projects = new ProjectService({
      assets: {} as never,
      library: {} as never,
      resolveFile: async () => null,
      appVersion: '0.0.0-test',
      libraryDir: () => root2,
      onChange: () => {},
      warn: () => {},
    });
    await projects.save(KEY, META, { picture: { sha256: 'c'.repeat(64) } });
    await projects.save(replayKey(5), META, { other: 'd'.repeat(64) });
    expect([...(await projects.assetHashes())].sort()).toEqual(['c'.repeat(64), 'd'.repeat(64)]);
    if (process.platform === 'win32' || process.getuid?.() === 0) return;
    const [first] = await projects.list();
    await chmod(path.join(root2, 'projects', `${first!.id}.json`), 0o000);
    await expect(projects.assetHashes()).rejects.toThrow();
    await chmod(path.join(root2, 'projects', `${first!.id}.json`), 0o644);
  });
});
