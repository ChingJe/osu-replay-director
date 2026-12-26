import {
  chmod,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { DraftStore } from '../src/index.ts';
import { queueFiles } from '../src/export/newer-queue.ts';
import { AppliedStore } from '../src/style-folders/applied-store.ts';
import { UNUSED_KEPT_MS, sweepDrafts } from '../src/style-folders/draft-sweep.ts';
import { PackStore } from '../src/style-packs/store.ts';
import { comboManifest, readPack, writeStyleFiles } from './style-folder-helpers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const hooks = vi.hoisted(() => ({
  /** Runs after `rm` of `target`, before the caller goes on. */
  afterRm: null as null | ((target: string) => Promise<void>),
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    rm: async (...args: Parameters<typeof actual.rm>) => {
      await actual.rm(...args);
      await hooks.afterRm?.(String(args[0]));
    },
  };
});

const DAY = 24 * 60 * 60 * 1000;

let root: string;
let warnings: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  warnings = [];
});
afterEach(() => {
  hooks.afterRm = null;
  return removeTempRoot(root);
});

const library = (): string => path.join(root, 'library');
const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );

function store(): DraftStore {
  return new DraftStore({
    folder: () => path.join(library(), 'style-drafts'),
    warn: (message) => warnings.push(message),
  });
}

/** Keeps the draft of the example combo style number `n`, from a folder of its own. */
async function keepDraft(drafts: DraftStore, n: number) {
  const folder = path.join(root, `folder-${n}`);
  await writeStyleFiles(folder, comboManifest(n));
  return drafts.keep(await readPack(folder), folder);
}

async function sweep(drafts: DraftStore, now: number) {
  return sweepDrafts({
    drafts,
    scanFolders: [path.join(library(), 'projects'), path.join(library(), 'layout-presets')],
    scanFiles: () => queueFiles(path.join(root, 'export-queue.json')),
    now,
    warn: (message) => warnings.push(message),
  });
}

/** A file that names the draft `id` among other things, as a project or a queue would. */
async function nameIn(file: string, id: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ clips: [{ look: { styleId: id } }], other: 'x' }));
}

describe('cleaning the drafts', () => {
  it('reads and makes nothing for a library that has no drafts', async () => {
    // Even the places that would be read are not there as folders: nothing is looked at.
    const result = await sweepDrafts({
      drafts: store(),
      scanFolders: [path.join(library(), 'projects')],
      scanFiles: async () => [],
      now: 0,
      warn: (message) => warnings.push(message),
    });
    expect(result).toEqual({ stopped: false, marked: 0, unmarked: 0, deleted: 0 });
    expect(warnings).toEqual([]);
  });

  it('marks a draft that nothing names, and deletes it only when the mark is a week old', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    const first = await sweep(drafts, 1_000_000);
    expect(first).toMatchObject({ stopped: false, marked: 1, deleted: 0 });
    const mark = path.join(drafts.folder, `${kept.sha256}.unused`);
    expect(await readFile(mark, 'utf-8')).toBe('1000000');
    // A day short of the week: still there, and the mark keeps its first time.
    await sweep(drafts, 1_000_000 + UNUSED_KEPT_MS - DAY);
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
    expect(await readFile(mark, 'utf-8')).toBe('1000000');
    // A week: gone, the archive and the mark with it.
    const last = await sweep(drafts, 1_000_000 + UNUSED_KEPT_MS);
    expect(last.deleted).toBe(1);
    expect(await exists(drafts.directory(kept.sha256))).toBe(false);
    expect(await exists(drafts.archiveFile(kept.sha256))).toBe(false);
    expect(await exists(mark)).toBe(false);
  });

  it('deletes a draft for good while it is read at the same time', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    await sweep(drafts, 0);
    // A read that listed the draft before its files went: it unpacks a lost folder again.
    const reader = new PackStore({ folder: () => drafts.folder, warn: () => {} });
    const parts = [drafts.directory(kept.sha256), drafts.archiveFile(kept.sha256)];
    hooks.afterRm = async (target) => {
      if (parts.includes(target)) await reader.inspect(kept.sha256);
    };
    expect((await sweep(drafts, UNUSED_KEPT_MS)).deleted).toBe(1);
    hooks.afterRm = null;
    expect(await exists(drafts.directory(kept.sha256))).toBe(false);
    expect(await exists(drafts.archiveFile(kept.sha256))).toBe(false);
  });

  it('waits seven days, to the millisecond, whatever the constant is called', async () => {
    expect(UNUSED_KEPT_MS).toBe(7 * 24 * 60 * 60 * 1000);
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    await sweep(drafts, 5_000);
    await sweep(drafts, 5_000 + 604_800_000 - 1);
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
    await sweep(drafts, 5_000 + 604_800_000);
    expect(await exists(drafts.directory(kept.sha256))).toBe(false);
  });

  it('reads the files in the folders below projects and layout presets too', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    const file = path.join(library(), 'projects', 'archive', '2026', 'old.json');
    await nameIn(file, kept.id);
    await sweep(drafts, 0);
    const result = await sweep(drafts, 10 * UNUSED_KEPT_MS);
    expect(result).toMatchObject({ stopped: false, marked: 0, deleted: 0 });
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'stops the round, marks and deletes nothing, when a file below them cannot be read',
    async () => {
      const kept = await keepDraft(store(), 1);
      const drafts = store();
      const file = path.join(library(), 'projects', 'locked.json');
      await nameIn(file, 'draft-0000000000000000:combo.other');
      await chmod(file, 0o000);
      try {
        const result = await sweep(drafts, 10 * UNUSED_KEPT_MS);
        expect(result).toEqual({ stopped: true, marked: 0, unmarked: 0, deleted: 0 });
        expect(await exists(path.join(drafts.folder, `${kept.sha256}.unused`))).toBe(false);
        expect(warnings.length).toBeGreaterThan(0);
      } finally {
        await chmod(file, 0o644);
      }
    },
  );

  it.each([
    ['a project', 'projects/abc.json'],
    ['a backup of a project', 'projects/abc.json.v1-backup'],
    ['a project set aside as damaged', 'projects/abc.json.damaged'],
    ['a layout preset', 'layout-presets/look.json'],
    ['a backup of a layout preset', 'layout-presets/look.json.v1-backup'],
    ['a damaged file that is no JSON at all', 'projects/broken.json'],
  ])('keeps a draft that only %s names', async (_what, where) => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    const file = path.join(library(), where);
    await mkdir(path.dirname(file), { recursive: true });
    // Not valid JSON for the damaged one, which names the draft all the same.
    await writeFile(
      file,
      where.includes('broken')
        ? `{"clips": [ {"look": "${kept.id}`
        : JSON.stringify({ id: kept.id }),
    );
    await sweep(drafts, 0);
    const result = await sweep(drafts, 10 * UNUSED_KEPT_MS);
    expect(result).toMatchObject({ stopped: false, marked: 0, deleted: 0 });
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
  });

  it('keeps a draft that only a queued job names (a file outside the library)', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    await nameIn(path.join(root, 'export-queue.json'), kept.id);
    await sweep(drafts, 0);
    await sweep(drafts, 10 * UNUSED_KEPT_MS);
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
  });

  it('keeps a draft that only an export kept for a newer version names', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    await nameIn(path.join(root, 'export-queue.json.newer-2'), kept.id);
    await sweep(drafts, 0);
    await sweep(drafts, 10 * UNUSED_KEPT_MS);
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
  });

  it('keeps a draft named by a file the size of many pieces, wherever the name falls', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    // A stream reads 64 KiB at a time: the name is cut across the boundary.
    const file = path.join(library(), 'projects', 'big.json');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${' '.repeat(65_536 - 9)}${kept.id}${' '.repeat(100)}`);
    await sweep(drafts, 0);
    await sweep(drafts, 10 * UNUSED_KEPT_MS);
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
  });

  it('takes the mark away from a draft that is named again, and keeps it', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    await sweep(drafts, 0);
    const mark = path.join(drafts.folder, `${kept.sha256}.unused`);
    expect(await exists(mark)).toBe(true);
    await nameIn(path.join(library(), 'projects', 'p.json'), kept.id);
    const result = await sweep(drafts, 3 * DAY);
    expect(result).toMatchObject({ unmarked: 1, deleted: 0 });
    expect(await exists(mark)).toBe(false);
    // Unnamed again, the week starts anew.
    await rm(path.join(library(), 'projects', 'p.json'));
    await sweep(drafts, 20 * DAY);
    expect(await readFile(mark, 'utf-8')).toBe(String(20 * DAY));
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
  });

  it('deletes nothing, and marks nothing, when one file that may name a draft cannot be read', async () => {
    const drafts = store();
    const named = await keepDraft(drafts, 1);
    const unnamed = await keepDraft(drafts, 2);
    // `projects` is a file where a folder should be: listing it fails.
    await writeFile(path.join(library(), 'projects'), 'in the way');
    await nameIn(path.join(library(), 'layout-presets', 'l.json'), named.id);
    const fresh = store();
    const result = await sweep(fresh, 10 * UNUSED_KEPT_MS);
    expect(result).toMatchObject({ stopped: true, marked: 0, deleted: 0 });
    expect(await exists(fresh.directory(unnamed.sha256))).toBe(true);
    expect(await exists(path.join(fresh.folder, `${unnamed.sha256}.unused`))).toBe(false);
    expect(warnings.some((message) => message.includes('not cleaned'))).toBe(true);
  });

  it('stops the round while the folder of the projects is a link to a drive that is not there', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    const drive = path.join(root, 'drive');
    await nameIn(path.join(drive, 'p.json'), kept.id);
    await symlink(drive, path.join(library(), 'projects'), 'junction');
    expect(await sweep(drafts, 0)).toMatchObject({ stopped: false, marked: 0 });
    await rename(drive, path.join(root, 'unplugged'));
    expect(await sweep(drafts, 0)).toEqual({ stopped: true, marked: 0, unmarked: 0, deleted: 0 });
    expect(warnings.some((message) => message.includes('not cleaned'))).toBe(true);
  });

  it.each(['projects/p.json', 'projects/archive/p.json', 'layout-presets/l.json'])(
    'stops the round while %s is a link to a drive that is not there',
    async (name) => {
      await keepDraft(store(), 1);
      const file = path.join(library(), name);
      await mkdir(path.dirname(file), { recursive: true });
      await symlink(path.join(root, 'unplugged', 'p.json'), file, 'junction');
      expect(await sweep(store(), 0)).toEqual({
        stopped: true,
        marked: 0,
        unmarked: 0,
        deleted: 0,
      });
    },
  );

  it.each([
    ['is a link to a drive that is not there', true],
    ['went away with its folder', false],
  ])('stops the round when the export queue %s', async (_name, linked) => {
    await keepDraft(store(), 1);
    const queue = path.join(root, 'settings', 'export-queue.json');
    if (linked) {
      await mkdir(path.dirname(queue));
      await symlink(path.join(root, 'unplugged', 'queue.json'), queue, 'junction');
    }
    const result = await sweepDrafts({
      drafts: store(),
      scanFolders: [],
      scanFiles: async () => [queue],
      now: 0,
      warn: (message) => warnings.push(message),
    });
    expect(result).toEqual({ stopped: true, marked: 0, unmarked: 0, deleted: 0 });
  });

  it.each(['projects', 'projects/aaaaaaaaaaaa.json'])(
    'marks no record of an applied look while %s is a link to a drive that is not there',
    async (name) => {
      const applied = new AppliedStore({
        folder: () => path.join(library(), 'style-drafts'),
        warn: (message) => warnings.push(message),
      });
      const layout = '{}';
      const id = 'draft-0123456789abcdef:combo.glow';
      const record = { number: 1, layout, sha256: sha256Hex(Buffer.from(layout)), given: [] };
      const kept = { ...record, drafts: ['0123456789abcdef'], styles: { 'styles/combo': id } };
      expect(await applied.write(root, 'aaaaaaaaaaaa', kept)).toBe(true);
      const options = {
        drafts: store(),
        applied,
        projectFile: (project: string) => path.join(library(), 'projects', `${project}.json`),
        scanFolders: [],
        scanFiles: async () => [],
        now: 0,
        warn: (message: string) => warnings.push(message),
      };
      const place = path.join(library(), name);
      await mkdir(path.dirname(place), { recursive: true });
      await symlink(path.join(root, 'unplugged'), place, 'junction');
      expect(await sweepDrafts(options)).toMatchObject({ stopped: true, marked: 0 });
      expect(await readdir(applied.folder)).toHaveLength(1);
      await rm(place);
      expect(await sweepDrafts(options)).toMatchObject({ stopped: false, marked: 1 });
    },
  );

  it('stops the round when the library is away for a moment, just as it is read', async () => {
    const kept = await keepDraft(store(), 1);
    const drafts = store();
    await nameIn(path.join(library(), 'projects', 'p.json'), kept.id);
    const listed = drafts.hashes.bind(drafts);
    const away = path.join(root, 'away');
    drafts.hashes = async () => {
      const hashes = await listed();
      await rename(library(), away);
      return hashes;
    };
    const result = await sweepDrafts({
      drafts,
      scanFolders: [path.join(library(), 'projects'), path.join(library(), 'layout-presets')],
      scanFiles: async () => {
        await rename(away, library());
        return [];
      },
      now: 0,
      warn: (message) => warnings.push(message),
    });
    expect(result).toEqual({ stopped: true, marked: 0, unmarked: 0, deleted: 0 });
  });

  it('leaves alone a draft kept or listed in this run, whatever its mark says', async () => {
    const drafts = store();
    const kept = await keepDraft(drafts, 1);
    await writeFile(path.join(drafts.folder, `${kept.sha256}.unused`), '0');
    const result = await sweep(drafts, 10 * UNUSED_KEPT_MS);
    expect(result.deleted).toBe(0);
    expect(await exists(drafts.directory(kept.sha256))).toBe(true);
    // The mark of a draft in use goes.
    expect(await exists(path.join(drafts.folder, `${kept.sha256}.unused`))).toBe(false);
  });

  it('leaves alone what is not a draft it can name, and a mark it cannot read counts from now', async () => {
    const drafts = store();
    const kept = await keepDraft(drafts, 1);
    const stray = path.join(drafts.folder, 'e'.repeat(64));
    await mkdir(stray);
    await writeFile(path.join(stray, 'style.json'), 'not json');
    const fresh = store();
    await writeFile(path.join(fresh.folder, `${kept.sha256}.unused`), 'garbage');
    const result = await sweep(fresh, 10 * UNUSED_KEPT_MS);
    expect(result.deleted).toBe(0);
    expect(await exists(stray)).toBe(true);
    expect(await readFile(path.join(fresh.folder, `${kept.sha256}.unused`), 'utf-8')).toBe(
      String(10 * UNUSED_KEPT_MS),
    );
  });

  it('removes what a crash left half made, once it is old', async () => {
    const drafts = store();
    await keepDraft(drafts, 1);
    const old = path.join(drafts.folder, '.tmp-0123456789ab');
    const young = path.join(drafts.folder, '.tmp-ba9876543210.ordstyle');
    await mkdir(old);
    await writeFile(young, 'half');
    const now = Date.now();
    await utimes(old, new Date(now - 2 * 60 * 60 * 1000), new Date(now - 2 * 60 * 60 * 1000));
    await sweep(store(), now);
    expect(await exists(old)).toBe(false);
    expect(await exists(young)).toBe(true);
    expect((await readdir(drafts.folder)).filter((name) => name.endsWith('.unused'))).toHaveLength(
      1,
    );
  });
});
