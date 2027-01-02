import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PICTURES_PER_REQUEST, defaultVersion } from '@ord/core';
import { OrdError, ProjectService } from '@ord/server';
import { createDispatcher } from '../src/ipc/dispatcher.ts';
import type { IpcHandlers } from '../src/ipc/dispatcher.ts';
import { createProjectHandlers } from '../src/handlers/project-handlers.ts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-project-handlers-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** The key of the form projects had before they had ids. */
const KEY_OLD = `replay:${'a'.repeat(32)}`;
const hex = (n: number): string => n.toString(16).padStart(32, '0');
/** A project id. */
const idOf = (n: number): string => n.toString(36).padStart(12, '0');
const ID = idOf(0xabc);
const COPY = idOf(0xc0c);
const META = {
  name: 'Artist - Song [Hard]',
  plays: [{ kind: 'replay' as const, hash: hex(0xabc) }],
  title: 'Artist - Song [Hard]',
  subtitle: 'Replay by someone',
  beatmapMd5: 'a'.repeat(32),
  durationMs: 90_000,
  mediaCount: 2,
  createdAt: 1_700_000_000_000,
};
/** The facts of a project of the play `n` (each play is a group of its own). */
const metaOf = (n: number) => ({ ...META, plays: [{ kind: 'replay' as const, hash: hex(n) }] });

function setup() {
  const changes: number[] = [];
  const warnings: string[] = [];
  const projects = new ProjectService({
    assets: {} as never,
    websitePictures: {} as never,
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
  const showOpenDialog = vi.fn(async (..._args: unknown[]) => [] as string[]);
  const showSaveDialog = vi.fn(async (..._args: unknown[]) => null as string | null);
  const refuseOsuFolder = vi.fn(async (_folder: string) => {});
  const keep = vi.fn(async (urls: readonly string[]) => urls.map(() => false as const));
  const handlers = createProjectHandlers({
    projects,
    websitePictures: { keep },
    trashItem,
    showOpenDialog,
    showSaveDialog,
    refuseOsuFolder,
    emit: () => {},
  });
  return {
    handlers,
    showOpenDialog,
    showSaveDialog,
    refuseOsuFolder,
    trashItem,
    projects,
    keep,
    changes,
    warnings,
    trashed,
    dispatch: createDispatcher(handlers as IpcHandlers),
  };
}

describe('project files', () => {
  it('are picked and exported in dialogs that remember their own folders', async () => {
    const { handlers, showOpenDialog, showSaveDialog } = setup();
    expect(await handlers['projects.pickFile']({})).toBeNull();
    expect(showOpenDialog).toHaveBeenCalledWith(expect.anything(), 'import-project');
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    expect(
      await handlers['projects.exportFile']({
        id: ID,
        pack: { assets: [], replays: [], beatmapSet: false, website: false },
      }),
    ).toBeNull();
    expect(showSaveDialog).toHaveBeenCalledWith(expect.anything(), 'export-project');
  });

  it('have their pictures copied by address, at most as many as one request takes', async () => {
    const { dispatch, keep } = setup();
    const url = 'https://a.ppy.sh/1?1.png';
    expect(await dispatch('projects.keepPictures', { urls: [url] })).toEqual({
      ok: true,
      value: [false],
    });
    expect(keep).toHaveBeenCalledWith([url]);
    for (const request of [
      {},
      { urls: url },
      { urls: [1] },
      { urls: ['x'.repeat(2049)] },
      { urls: Array.from({ length: MAX_PICTURES_PER_REQUEST + 1 }, () => url) },
      { urls: [], folder: '/tmp' },
    ]) {
      expect(await dispatch('projects.keepPictures', request)).toMatchObject({ ok: false });
    }
    expect(keep).toHaveBeenCalledTimes(1);
  });

  it('keep a project under its id, whole, in the library’s projects folder', async () => {
    const { handlers } = setup();
    expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'missing' });
    await handlers['projects.save']({
      id: ID,
      meta: META,
      project: { layout: [1, 2], text: 'x\ny' },
      create: true,
    });
    const got = await handlers['projects.get']({ id: ID });
    expect(got).toMatchObject({
      status: 'ok',
      project: { layout: [1, 2], text: 'x\ny' },
      meta: META,
    });
    expect(await readdir(path.join(root, 'projects'))).toEqual([`${ID}.json`]);
    // One JSON document, the facts it is listed by on the first line.
    const text = await readFile(path.join(root, 'projects', `${ID}.json`), 'utf-8');
    expect(JSON.parse(text)).toMatchObject({ id: ID, project: { layout: [1, 2] } });
    expect(text.split('\n')[0]).toContain('"title":"Artist - Song [Hard]"');
  });

  it('are as many as the user makes: none is dropped', async () => {
    const { handlers } = setup();
    for (let i = 0; i < 120; i++) {
      await handlers['projects.save']({
        id: idOf(i),
        meta: metaOf(i),
        project: { i },
        create: true,
      });
    }
    expect(await handlers['projects.list']({})).toHaveLength(120);
    expect(await handlers['projects.get']({ id: idOf(0) })).toMatchObject({
      status: 'ok',
      project: { i: 0 },
    });
  });

  it('are listed with what the list shows, the most recently saved first', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: idOf(1), meta: metaOf(1), project: {}, create: true });
    await handlers['projects.save']({
      id: idOf(2),
      meta: {
        ...META,
        name: 'B',
        plays: [{ kind: 'auto', md5: 'b'.repeat(32) }],
        title: 'B',
        subtitle: 'Auto',
        beatmapMd5: null,
      },
      project: {},
      create: true,
    });
    const old = new Date(Date.now() - 100_000);
    const { utimes } = await import('node:fs/promises');
    await utimes(path.join(root, 'projects', `${idOf(1)}.json`), old, old);
    const again = await handlers['projects.list']({});
    expect(again.map((entry) => [entry.id, entry.meta?.title, entry.damaged])).toEqual([
      [idOf(2), 'B', false],
      [idOf(1), META.title, false],
    ]);
    expect(again[1]).toMatchObject({ meta: { ...META, plays: metaOf(1).plays } });
    expect(again[1]!.bytes).toBeGreaterThan(0);
  });

  it('that are damaged affect only themselves: they stay as they are and are listed as damaged', async () => {
    const { handlers, warnings } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    await handlers['projects.save']({
      id: idOf(3),
      meta: metaOf(3),
      project: { b: 2 },
      create: true,
    });
    const file = path.join(root, 'projects', `${ID}.json`);
    await writeFile(file, '{"format":"x"');
    const broken = (await handlers['projects.list']({})).find((entry) => entry.id === ID)!;
    expect(broken).toMatchObject({ damaged: true, meta: null });
    expect(await handlers['projects.get']({ id: idOf(3) })).toMatchObject({
      status: 'ok',
      project: { b: 2 },
    });
    expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'damaged' });
    expect(warnings.some((w) => w.includes('cannot be read'))).toBe(true);
    expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'damaged' });
    // Not written over by a new project either.
    await expect(
      handlers['projects.save']({ id: ID, meta: META, project: { a: 3 }, create: true }),
    ).rejects.toThrow();
    expect(await readFile(file, 'utf-8')).toBe('{"format":"x"');
    expect((await readdir(path.join(root, 'projects'))).sort()).toEqual(
      [`${ID}.json`, `${idOf(3)}.json`].sort(),
    );
  });

  it('leave a damaged file as it is however often it is read, and open it once it is mended', async () => {
    const { handlers } = setup();
    const file = path.join(root, 'projects', `${ID}.json`);
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    const whole = await readFile(file, 'utf-8');
    for (const damage of ['first damage', 'second damage']) {
      await writeFile(file, damage);
      expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'damaged' });
      expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'damaged' });
      expect(await readFile(file, 'utf-8')).toBe(damage);
    }
    expect(await readdir(path.join(root, 'projects'))).toEqual([`${ID}.json`]);
    await writeFile(file, whole);
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({ project: { a: 1 } });
  });

  it('are left where they are by a reader that only peeks', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    const file = path.join(root, 'projects', `${ID}.json`);
    await writeFile(file, 'broken');
    expect(await handlers['projects.get']({ id: ID, peek: true })).toEqual({ status: 'damaged' });
    expect(await readFile(file, 'utf-8')).toBe('broken');
    expect(await readdir(path.join(root, 'projects'))).toEqual([path.basename(file)]);
  });

  it('are set aside when the page asks, with the name they were kept as', async () => {
    const { handlers } = setup();
    expect(await handlers['projects.setAside']({ id: ID })).toEqual({ fileName: null });
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    const { fileName } = await handlers['projects.setAside']({ id: ID });
    expect(fileName).toBe(`${ID}.json.damaged`);
    expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'missing' });
    expect(await readdir(path.join(root, 'projects'))).toEqual([fileName]);
  });

  it('tell the page the list changed when one is saved', async () => {
    const { handlers, changes } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: {}, create: true });
    expect(changes).toHaveLength(1);
  });

  it('lose the temporary files a crash left only once they are a day old', async () => {
    const { handlers, projects: projectService } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: {}, create: true });
    const folder = path.join(root, 'projects');
    const old = path.join(folder, `${ID}.json.0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.tmp`);
    const fresh = path.join(folder, `${ID}.json.1f1f1f1f-1f1f-4f1f-8f1f-1f1f1f1f1f1f.tmp`);
    const other = path.join(folder, 'notes.txt');
    for (const file of [old, fresh, other]) await writeFile(file, 'x');
    const { utimes } = await import('node:fs/promises');
    const longAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await utimes(old, longAgo, longAgo);
    await utimes(other, longAgo, longAgo);
    await projectService.removeStaleTemporaries();
    expect((await readdir(folder)).sort()).toEqual(
      [`${ID}.json`, path.basename(fresh), 'notes.txt'].sort(),
    );
  });

  it('are not read from a file that holds another id or format', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    const file = path.join(root, 'projects', `${ID}.json`);
    const text = await readFile(file, 'utf-8');
    const newer = text.replace('"version":2', '"version":4');
    await writeFile(file, newer);
    expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'newer' });
    await expect(
      handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: false }),
    ).rejects.toThrow('made by a newer version');
    expect(await readFile(file, 'utf-8')).toBe(newer);
    await writeFile(file, text.replace(`"id":"${ID}"`, `"id":"${idOf(4)}"`));
    expect(await handlers['projects.get']({ id: ID })).toEqual({ status: 'damaged' });
  });

  it('keep a version 1 file beside the first write over it, and delete that copy with the project', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    const file = path.join(root, 'projects', `${ID}.json`);
    const written = await readFile(file, 'utf-8');
    // A file as 0.2.2 wrote it: version 1.
    await writeFile(file, written.replace('"version":2', '"version":1'));
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({ status: 'ok', version: 1 });
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 2 }, create: false });
    const backup = `${file}.v1-backup`;
    expect(await readFile(backup, 'utf-8')).toContain('"a":1');
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({ status: 'ok', version: 2 });
    // The next write does not replace the backup: it stays the file as 0.2.2 left it.
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 3 }, create: false });
    expect(await readFile(backup, 'utf-8')).toContain('"a":1');
    // The backup is not a project of the list.
    expect(await handlers['projects.list']({})).toHaveLength(1);
    await handlers['projects.delete']({ id: ID });
    expect(await readdir(path.join(root, 'projects'))).toEqual([]);
  });

  it('are never told as deleted while the library folder cannot be reached', async () => {
    const { dispatch, handlers, projects, trashItem } = setup();
    for (const n of [1, 2])
      await handlers['projects.save']({ id: idOf(n), meta: metaOf(n), project: {}, create: true });
    const id = idOf(1);
    const pack = { assets: [], replays: [], beatmapSet: false, website: false };
    const away = `${root}-away`;
    const asked: [string, () => Promise<unknown>][] = [
      ['delete', () => handlers['projects.delete']({ id })],
      ['list', () => handlers['projects.list']({})],
      ['get', () => handlers['projects.get']({ id })],
      ['rename', () => handlers['projects.rename']({ id, name: 'Other' })],
      ['duplicate', () => handlers['projects.duplicate']({ id, name: 'Other', copyId: COPY })],
      ['exportPlan', () => handlers['projects.exportPlan']({ id })],
      ['exportFile', () => projects.exportFile(id, pack, `${root}.ordproject`)],
      ['setAside', () => handlers['projects.setAside']({ id })],
      ['files in use', () => projects.assetHashes()],
    ];
    await rename(root, away);
    try {
      for (const [name, ask] of asked) {
        await expect(ask(), name).rejects.toMatchObject({ code: 'FOLDER_UNREACHABLE' });
      }
    } finally {
      await rename(away, root);
    }
    expect(await handlers['projects.list']({})).toHaveLength(2);
    // The drive goes while the trash is asked: its own words would name no reason.
    trashItem.mockImplementationOnce(async () => {
      await rename(root, away);
      throw new Error('Failed to move item to trash');
    });
    try {
      expect(await dispatch('projects.delete', { id })).toMatchObject({
        ok: false,
        error: { code: 'FOLDER_UNREACHABLE' },
      });
    } finally {
      await rename(away, root);
    }
  });

  it('stay when the trash does not take them, and say why', async () => {
    const { dispatch, handlers, trashItem, trashed } = setup();
    for (const n of [1, 2, 3]) {
      await handlers['projects.save']({ id: idOf(n), meta: metaOf(n), project: {}, create: true });
    }
    const said = async (n: number, error: Error | null) => {
      if (error !== null) trashItem.mockRejectedValueOnce(error);
      const result = await dispatch('projects.delete', { id: idOf(n) });
      return result.ok ? 'deleted' : [result.error.code, result.error.message];
    };
    expect(await said(1, new Error('Failed to move item to trash: 0x80070020 being used'))).toEqual(
      ['IN_USE', 'Its file is open in another program. Close it there, then try again.'],
    );
    expect(await said(2, new Error('Failed to move item to trash'))).toEqual([
      'WRITE_FAILED',
      'The system’s trash did not take its file.',
    ]);
    expect(await said(3, null)).toBe('deleted');
    expect(trashed).toHaveLength(1);
    const left = (await handlers['projects.list']({})).map((entry) => entry.id).sort();
    expect(left).toEqual([idOf(1), idOf(2)]);
  });

  it('go to the trash when deleted, and tell the page the list changed', async () => {
    const { handlers, trashed, changes } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: {}, create: true });
    changes.length = 0;
    await handlers['projects.delete']({ id: ID });
    expect(trashed).toEqual([path.join(root, 'projects', `${ID}.json`)]);
    expect(await handlers['projects.list']({})).toEqual([]);
    expect(changes).toHaveLength(1);
    await expect(handlers['projects.delete']({ id: ID })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'tell why a project could not be written, keep the old file, and write again later',
    async () => {
      const { handlers } = setup();
      await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
      const folder = path.join(root, 'projects');
      await chmod(folder, 0o555);
      try {
        await expect(
          handlers['projects.save']({ id: ID, meta: META, project: { a: 2 }, create: false }),
        ).rejects.toMatchObject({
          code: 'WRITE_FAILED',
          message: expect.stringMatching(/permission denied.*the project was not saved/),
        });
      } finally {
        await chmod(folder, 0o755);
      }
      expect(await handlers['projects.get']({ id: ID })).toMatchObject({ project: { a: 1 } });
      expect((await readdir(folder)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
      await handlers['projects.save']({ id: ID, meta: META, project: { a: 2 }, create: false });
      expect(await handlers['projects.get']({ id: ID })).toMatchObject({ project: { a: 2 } });
    },
  );

  it('are made once: a new project needs a free id and a name no other version of its play has', async () => {
    const { handlers, projects } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    // The id is taken.
    await expect(
      handlers['projects.save']({
        id: ID,
        meta: { ...META, name: 'Other' },
        project: {},
        create: true,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringMatching(/id/) });
    // The name is taken by a version of the same play (case aside), not by another play's.
    await expect(
      handlers['projects.save']({
        id: idOf(5),
        meta: { ...META, name: META.name.toUpperCase() },
        project: {},
        create: true,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining(META.name) });
    await handlers['projects.save']({ id: idOf(6), meta: metaOf(6), project: {}, create: true });
    await handlers['projects.save']({
      id: idOf(7),
      meta: { ...META, name: 'Final cut' },
      project: { v: 2 },
      create: true,
    });
    expect(await handlers['projects.list']({})).toHaveLength(3);
    // Nothing of a refused save is written.
    expect(await readdir(path.join(root, 'projects'))).not.toContain(`${idOf(5)}.json`);
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({ project: { a: 1 } });
    // Saving over a version needs it to be there.
    await expect(
      handlers['projects.save']({ id: idOf(8), meta: META, project: {}, create: false }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await readdir(path.join(root, 'projects'))).not.toContain(`${idOf(8)}.json`);
    // Saves asked for together are checked one after the other: only one makes the name.
    const together = await Promise.allSettled(
      [10, 11, 12].map((n) => projects.save(idOf(n), { ...META, name: 'Race' }, {}, true)),
    );
    expect(together.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('are renamed in their header alone: the project, id and time made stay as they were', async () => {
    const { handlers, changes } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: [1, 2] }, create: true });
    await handlers['projects.save']({
      id: idOf(2),
      meta: { ...META, name: 'Other cut' },
      project: {},
      create: true,
    });
    const file = path.join(root, 'projects', `${ID}.json`);
    const before = await readFile(file, 'utf-8');
    changes.length = 0;
    const renamed = await handlers['projects.rename']({ id: ID, name: '  Final cut  ' });
    expect(renamed).toMatchObject({ id: ID, damaged: false, meta: { ...META, name: 'Final cut' } });
    expect(changes).toHaveLength(1);
    const after = await readFile(file, 'utf-8');
    // Only the name differs; the project is the same bytes.
    expect(after.replace('"name":"Final cut"', `"name":"${META.name}"`)).toBe(before);
    expect(after.split('\n').slice(1)).toEqual(before.split('\n').slice(1));
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({
      status: 'ok',
      project: { a: [1, 2] },
      meta: { name: 'Final cut', createdAt: META.createdAt },
    });
    // The same name again, and the same name in other letters, are the version's own.
    await handlers['projects.rename']({ id: ID, name: 'Final cut' });
    expect((await handlers['projects.rename']({ id: ID, name: 'FINAL CUT' })).meta?.name).toBe(
      'FINAL CUT',
    );
  });

  it('are not made the version a play opens with by a rename, which is not an edit', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    await handlers['projects.save']({
      id: idOf(2),
      meta: { ...META, name: 'Newer' },
      project: {},
      create: true,
    });
    const { utimes } = await import('node:fs/promises');
    const old = new Date(Date.now() - 100_000);
    await utimes(path.join(root, 'projects', `${ID}.json`), old, old);
    const before = await handlers['projects.list']({});
    expect(defaultVersion(before, META.plays[0]!)?.id).toBe(idOf(2));
    const renamed = await handlers['projects.rename']({ id: ID, name: 'Edited name' });
    const after = await handlers['projects.list']({});
    expect(renamed.modifiedAt).toBe(before.find((entry) => entry.id === ID)!.modifiedAt);
    expect(after.map((entry) => [entry.id, entry.modifiedAt])).toEqual(
      before.map((entry) => [entry.id, entry.modifiedAt]),
    );
    expect(defaultVersion(after, META.plays[0]!)?.id).toBe(idOf(2));
    // A copy is made now, so it is the newest.
    const copy = await handlers['projects.duplicate']({ id: ID, name: 'A copy', copyId: COPY });
    expect(defaultVersion(await handlers['projects.list']({}), META.plays[0]!)?.id).toBe(copy.id);
  });

  it('are not made the version a play opens with by a save that asks to keep the time', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    await handlers['projects.save']({
      id: idOf(2),
      meta: { ...META, name: 'Newer' },
      project: {},
      create: true,
    });
    const { utimes } = await import('node:fs/promises');
    const old = new Date(Date.now() - 100_000);
    await utimes(path.join(root, 'projects', `${ID}.json`), old, old);
    // Age the newer version too, so a fresh edit of ID later cannot tie with it in the same
    // millisecond under load: ID (-100 s) < idOf(2) (-50 s) < a real edit (now).
    const mid = new Date(Date.now() - 50_000);
    await utimes(path.join(root, 'projects', `${idOf(2)}.json`), mid, mid);
    const before = await handlers['projects.list']({});
    const oldTime = before.find((entry) => entry.id === ID)!.modifiedAt;
    // A measure kept with the project is no edit: the content changes, the time does not.
    await handlers['projects.save']({
      id: ID,
      meta: META,
      project: { a: 2 },
      create: false,
      keepTime: true,
    });
    const kept = await handlers['projects.list']({});
    expect(kept.find((entry) => entry.id === ID)!.modifiedAt).toBe(oldTime);
    expect(defaultVersion(kept, META.plays[0]!)?.id).toBe(idOf(2));
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({
      status: 'ok',
      project: { a: 2 },
    });
    // An edit (no `keepTime`) is the last edit, as before.
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 3 }, create: false });
    const edited = await handlers['projects.list']({});
    expect(edited.find((entry) => entry.id === ID)!.modifiedAt).toBeGreaterThan(oldTime);
    expect(defaultVersion(edited, META.plays[0]!)?.id).toBe(ID);
  });

  it('are not renamed to a name another version of the play has, a name that is none, or when absent', async () => {
    const { handlers, changes } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: {}, create: true });
    await handlers['projects.save']({
      id: idOf(2),
      meta: { ...META, name: 'Other cut' },
      project: {},
      create: true,
    });
    // Another play's version of that name is no hindrance.
    await handlers['projects.save']({
      id: idOf(3),
      meta: { ...metaOf(3), name: 'Elsewhere' },
      project: {},
      create: true,
    });
    changes.length = 0;
    await expect(handlers['projects.rename']({ id: ID, name: 'other CUT' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('Other cut'),
    });
    await handlers['projects.rename']({ id: ID, name: 'Elsewhere' });
    for (const name of ['', '   ', 'x'.repeat(81), 'bell\u0007']) {
      await expect(handlers['projects.rename']({ id: ID, name })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
    await expect(handlers['projects.rename']({ id: idOf(9), name: 'X' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(changes).toHaveLength(1);
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({
      meta: { name: 'Elsewhere' },
    });
  });

  it('are saved over without their name, play or time made: those are the file’s own', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { v: 1 }, create: true });
    // Another window renames the version; this window saves on with the name it opened with.
    await handlers['projects.rename']({ id: ID, name: 'Renamed elsewhere' });
    await handlers['projects.save']({
      id: ID,
      meta: {
        ...META,
        plays: [{ kind: 'auto', md5: 'c'.repeat(32) }],
        title: 'A later title',
        durationMs: 12_345,
        mediaCount: 7,
        createdAt: 99,
      },
      project: { v: 2 },
      create: false,
    });
    expect(await handlers['projects.get']({ id: ID })).toMatchObject({
      status: 'ok',
      project: { v: 2 },
      meta: {
        name: 'Renamed elsewhere',
        plays: META.plays,
        createdAt: META.createdAt,
        title: 'A later title',
        durationMs: 12_345,
        mediaCount: 7,
      },
    });
    // A file whose header cannot be read is replaced as the page describes it, by a run that has
    // not read or written it (for this one it was changed elsewhere).
    await writeFile(path.join(root, 'projects', `${ID}.json`), 'broken');
    await expect(
      handlers['projects.save']({ id: ID, meta: META, project: { v: 3 }, create: false }),
    ).rejects.toMatchObject({ code: 'CHANGED_ELSEWHERE' });
    const later = setup().handlers;
    await later['projects.save']({ id: ID, meta: META, project: { v: 3 }, create: false });
    expect(await later['projects.get']({ id: ID })).toMatchObject({
      project: { v: 3 },
      meta: { name: META.name },
    });
  });

  it('are duplicated as a new version: another id, name and time, the project the same bytes', async () => {
    const { handlers, changes } = setup();
    await handlers['projects.save']({
      id: ID,
      meta: META,
      project: { layout: [1, 2], text: 'x\ny' },
      create: true,
    });
    const before = await readFile(path.join(root, 'projects', `${ID}.json`), 'utf-8');
    changes.length = 0;
    const copy = await handlers['projects.duplicate']({ id: ID, name: 'Take two', copyId: COPY });
    expect(changes).toHaveLength(1);
    expect(copy.id).toBe(COPY);
    expect(copy.meta).toMatchObject({ ...META, name: 'Take two', createdAt: expect.any(Number) });
    expect(copy.meta!.createdAt).toBeGreaterThan(META.createdAt);
    const text = await readFile(path.join(root, 'projects', `${copy.id}.json`), 'utf-8');
    expect(text.split('\n').slice(1)).toEqual(before.split('\n').slice(1));
    expect(await readFile(path.join(root, 'projects', `${ID}.json`), 'utf-8')).toBe(before);
    expect((await handlers['projects.list']({})).map((entry) => entry.id).sort()).toEqual(
      [ID, copy.id].sort(),
    );
    // A name taken, or a project not there.
    await expect(
      handlers['projects.duplicate']({ id: ID, name: 'take TWO', copyId: idOf(0xc0d) }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(
      handlers['projects.duplicate']({ id: ID, name: META.name, copyId: idOf(0xc0d) }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(
      handlers['projects.duplicate']({ id: idOf(9), name: 'Y', copyId: idOf(0xc0d) }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      handlers['projects.duplicate']({ id: ID, name: ' ', copyId: idOf(0xc0d) }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(await handlers['projects.list']({})).toHaveLength(2);
  });

  it('stay deleted when a rename or a copy of them is under way', async () => {
    const { handlers, trashed } = setup();
    for (const [name, change] of [
      ['rename', () => handlers['projects.rename']({ id: ID, name: 'Renamed' })],
      ['duplicate', () => handlers['projects.duplicate']({ id: ID, name: 'Copied', copyId: COPY })],
    ] as const) {
      await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
      trashed.length = 0;
      const results = await Promise.allSettled([change(), handlers['projects.delete']({ id: ID })]);
      // The change came first and the deletion after it, or the deletion came first and the
      // change found nothing; the deleted file is not made again either way.
      expect(trashed, name).toEqual([path.join(root, 'projects', `${ID}.json`)]);
      expect(results[1]!.status, name).toBe('fulfilled');
      const left = (await handlers['projects.list']({})).map((entry) => entry.id);
      expect(left.includes(ID), name).toBe(false);
      for (const id of left) await handlers['projects.delete']({ id });
    }
  });

  it('leave a damaged file as it is when it is read twice at once', async () => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: { a: 1 }, create: true });
    const file = path.join(root, 'projects', `${ID}.json`);
    await writeFile(file, 'broken');
    const reads = await Promise.all([
      handlers['projects.get']({ id: ID }),
      handlers['projects.get']({ id: ID }),
    ]);
    expect(reads).toEqual([{ status: 'damaged' }, { status: 'damaged' }]);
    expect(await readFile(file, 'utf-8')).toBe('broken');
    expect(await readdir(path.join(root, 'projects'))).toEqual([`${ID}.json`]);
  });

  it.each([
    ['not a project', () => 'broken'],
    ['cut short after its first line', (whole: string) => whole.slice(0, whole.indexOf('\n') + 2)],
  ])('are not renamed or duplicated when the file cannot be read: %s', async (_, cut) => {
    const { handlers } = setup();
    await handlers['projects.save']({ id: ID, meta: META, project: {}, create: true });
    const file = path.join(root, 'projects', `${ID}.json`);
    const left = cut(await readFile(file, 'utf-8'));
    await writeFile(file, left);
    await expect(handlers['projects.rename']({ id: ID, name: 'X' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      handlers['projects.duplicate']({ id: ID, name: 'X', copyId: COPY }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(await readFile(file, 'utf-8')).toBe(left);
    expect(await readdir(path.join(root, 'projects'))).toEqual([`${ID}.json`]);
  });

  it('leave a file named otherwise than by an id alone: it is not listed, read or removed', async () => {
    const { handlers, projects } = setup();
    const folder = path.join(root, 'projects');
    await mkdir(folder);
    const old = path.join(folder, `${'0'.repeat(32)}.json`);
    await writeFile(old, '{"format":"osu-replay-director/project","version":1,"key":"x"}\n');
    await handlers['projects.save']({ id: ID, meta: META, project: {}, create: true });
    expect((await handlers['projects.list']({})).map((entry) => entry.id)).toEqual([ID]);
    await expect(handlers['projects.delete']({ id: '0'.repeat(32) })).rejects.toBeDefined();
    await projects.removeStaleTemporaries();
    expect(await readFile(old, 'utf-8')).toContain('"key"');
  });

  it('are exported into one folder, each under its name, over no file that is there', async () => {
    const { dispatch, handlers, showOpenDialog, projects } = setup();
    const folder = path.join(root, 'out');
    await mkdir(folder);
    await writeFile(path.join(folder, 'Same.ordproject'), 'mine');
    const exportFile = vi.spyOn(projects, 'exportInto');
    showOpenDialog.mockResolvedValueOnce([folder]);
    const picked = (await handlers['projects.pickExportFolder']({}))!;
    expect(picked.path).toBe(folder);
    expect(showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({ properties: ['openDirectory'] }),
      'export-projects-folder',
    );
    const pack = { assets: [], replays: [], beatmapSet: false, website: false };
    for (const [n, name] of ['Same', 'CON', 'a/b: c?'].entries()) {
      const meta = { ...metaOf(n), name };
      await handlers['projects.save']({ id: idOf(n), meta, project: {}, create: true });
      exportFile.mockResolvedValueOnce({} as never);
      await handlers['projects.exportInto']({ id: idOf(n), pack, folder: picked.token });
    }
    expect(exportFile.mock.calls).toEqual([
      [idOf(0), pack, folder, 'Same'],
      [idOf(1), pack, folder, 'CON_'],
      [idOf(2), pack, folder, expect.not.stringMatching(/[/:?]/)],
    ]);
    // A page can write only where the user chose.
    for (const unknown of ['f'.repeat(32), folder]) {
      const refused = await dispatch('projects.exportInto', { id: ID, pack, folder: unknown });
      expect(refused.ok).toBe(false);
    }
    expect(exportFile).toHaveBeenCalledTimes(3);
  });

  it('are not exported into a folder of osu!, nor when no folder is chosen', async () => {
    const { handlers, showOpenDialog, refuseOsuFolder } = setup();
    expect(await handlers['projects.pickExportFolder']({})).toBeNull();
    showOpenDialog.mockResolvedValueOnce(['/osu/Songs']);
    refuseOsuFolder.mockRejectedValueOnce(new OrdError('WRITE_FAILED', 'Nothing can be saved'));
    await expect(handlers['projects.pickExportFolder']({})).rejects.toMatchObject({
      code: 'WRITE_FAILED',
    });
    expect(refuseOsuFolder).toHaveBeenCalledWith('/osu/Songs');
  });

  it('are not exported with a file packed twice, one that is not a hash, or too many', async () => {
    const { dispatch } = setup();
    const id = 'a'.repeat(12);
    const code = async (assets: unknown, replays: unknown = [], website: unknown = false) => {
      const result = await dispatch('projects.exportFile', {
        id,
        pack: { assets, replays, beatmapSet: false, website },
      });
      return result.ok ? 'ok' : result.error.code;
    };
    const hash = (c: string) => c.repeat(64);
    // Distinct hashes pass the shape check (the service then answers for the project).
    expect(await code([hash('b'), hash('c')])).not.toBe('INVALID_CALL');
    expect(await code([hash('b'), hash('b')])).toBe('INVALID_CALL');
    expect(await code(['not-a-hash'])).toBe('INVALID_CALL');
    expect(await code([hash('B')])).toBe('INVALID_CALL');
    expect(await code('b'.repeat(64))).toBe('INVALID_CALL');
    expect(
      await code(Array.from({ length: 101 }, (_, i) => i.toString(16).padStart(64, '0'))),
    ).toBe('INVALID_CALL');
    const replay = (c: string) => c.repeat(32);
    expect(await code([], [replay('a'), replay('b')])).not.toBe('INVALID_CALL');
    expect(await code([], true)).toBe('INVALID_CALL');
    expect(await code([], [replay('a'), replay('a')])).toBe('INVALID_CALL');
    expect(await code([], [replay('a'), replay('b'), replay('c')])).toBe('INVALID_CALL');
    expect(await code([], [hash('a')])).toBe('INVALID_CALL');
    expect(await code([], [replay('A')])).toBe('INVALID_CALL');
    expect(await code([], replay('a'))).toBe('INVALID_CALL');
    expect(await code([], [], 'no')).toBe('INVALID_CALL');
    expect(await code([], [], null)).toBe('INVALID_CALL');
  });

  it('are refused by the dispatcher when the request is not what the channel takes', async () => {
    const { dispatch } = setup();
    const code = async (
      channel:
        | 'projects.get'
        | 'projects.save'
        | 'projects.delete'
        | 'projects.rename'
        | 'projects.duplicate',
      request: unknown,
    ) => {
      const result = await dispatch(channel, request);
      return result.ok ? 'ok' : result.error.code;
    };
    expect(await code('projects.get', { key: ID })).toBe('INVALID_CALL');
    expect(await code('projects.get', { id: 'nonsense' })).toBe('INVALID_CALL');
    expect(await code('projects.get', { id: 'ABCDEFGHIJKL' })).toBe('INVALID_CALL');
    expect(await code('projects.get', { id: 'a'.repeat(32) })).toBe('INVALID_CALL');
    expect(await code('projects.delete', { id: '../x' })).toBe('INVALID_CALL');
    expect(await code('projects.delete', { id: 'g'.repeat(32) })).toBe('INVALID_CALL');
    expect(await code('projects.rename', { id: ID, name: 'X' })).not.toBe('INVALID_CALL');
    expect(await code('projects.rename', { id: ID })).toBe('INVALID_CALL');
    expect(await code('projects.rename', { id: ID, name: 7 })).toBe('INVALID_CALL');
    expect(await code('projects.rename', { id: 'nope', name: 'X' })).toBe('INVALID_CALL');
    expect(await code('projects.duplicate', { id: ID, name: 'x'.repeat(1001), copyId: COPY })).toBe(
      'INVALID_CALL',
    );
    expect(await code('projects.duplicate', { id: ID, name: 'X', copyId: COPY, extra: 1 })).toBe(
      'INVALID_CALL',
    );
    expect(await code('projects.duplicate', { id: ID, name: 'X' })).toBe('INVALID_CALL');
    expect(await code('projects.duplicate', { id: ID, name: 'X', copyId: 'nope' })).toBe(
      'INVALID_CALL',
    );
    const save = (over: Record<string, unknown>) =>
      code('projects.save', { id: ID, meta: META, project: {}, create: true, ...over });
    expect(await save({})).toBe('ok');
    for (const project of [[], 'text', { f: () => 1 }, { n: Number.NaN }]) {
      expect(await save({ project })).toBe('INVALID_CALL');
    }
    expect(await save({ create: 'yes' })).toBe('INVALID_CALL');
    expect(await save({ create: undefined })).toBe('INVALID_CALL');
    expect(await save({ key: KEY_OLD })).toBe('INVALID_CALL');
    for (const meta of [
      { ...META, beatmapMd5: 'xyz' },
      { title: 'x' },
      { ...META, name: '  ' },
      { ...META, name: 'x'.repeat(81) },
      { ...META, name: 'bell\u0007' },
      { ...META, plays: [] },
      { ...META, plays: [META.plays[0], { kind: 'auto', md5: 'b'.repeat(32) }] },
      { ...META, plays: [{ kind: 'replay', hash: 'abc' }] },
      { ...META, plays: [{ kind: 'auto', hash: 'b'.repeat(32) }] },
      { ...META, durationMs: -1 },
      { ...META, mediaCount: 1.5 },
      { ...META, createdAt: 'yesterday' },
      { ...META, extra: 1 },
    ]) {
      expect(await save({ meta }), JSON.stringify(meta)).toBe('INVALID_CALL');
    }
  });

  async function twoProjectsWithHashes() {
    const root2 = path.join(root, 'lib');
    await mkdir(root2);
    const projects = new ProjectService({
      assets: {} as never,
      websitePictures: {} as never,
      library: {} as never,
      resolveFile: async () => null,
      appVersion: '0.0.0-test',
      libraryDir: () => root2,
      onChange: () => {},
      warn: () => {},
    });
    await projects.save(ID, META, { picture: { sha256: 'c'.repeat(64) } }, true);
    await projects.save(idOf(5), metaOf(5), { other: 'd'.repeat(64) }, true);
    return { projects, root2 };
  }

  it('are found by the hashes their files hold', async () => {
    const { projects } = await twoProjectsWithHashes();
    expect([...(await projects.assetHashes())].sort()).toEqual(['c'.repeat(64), 'd'.repeat(64)]);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'cannot be forgotten by a file that cannot be read',
    async () => {
      const { projects, root2 } = await twoProjectsWithHashes();
      const [first] = await projects.list();
      await chmod(path.join(root2, 'projects', `${first!.id}.json`), 0o000);
      await expect(projects.assetHashes()).rejects.toThrow();
      await chmod(path.join(root2, 'projects', `${first!.id}.json`), 0o644);
    },
  );
});
