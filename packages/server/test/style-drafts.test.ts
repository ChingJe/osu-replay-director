import { chmod, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { draftHashOf, draftStyleId } from '@ord/core';
import { layoutPresetWithPack } from '../../../test-support/layout-presets.ts';
import { DraftStore, LayoutPresetService, StylePackService } from '../src/index.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import type { OrdRoots } from '../src/ord-url.ts';
import { draftContentHash, packIdIn } from '../src/style-packs/drafts.ts';
import {
  comboManifest,
  readPack,
  writeFramedFolder,
  writeStyleFiles,
} from './style-folder-helpers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let warnings: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  warnings = [];
});
afterEach(() => removeTempRoot(root));

function store(): DraftStore {
  return new DraftStore({
    folder: () => path.join(root, 'library', 'style-drafts'),
    warn: (message) => warnings.push(message),
  });
}

const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );

describe('the hash a draft is named by', () => {
  const files = new Map<string, Uint8Array>([
    ['style.json', Buffer.from('{}')],
    ['images/a.png', Buffer.from([1, 2, 3])],
  ]);

  it('is the same for the same place and files, whatever the order they are given in', () => {
    const reversed = new Map([...files].reverse());
    expect(draftContentHash('/work/mine', files)).toBe(draftContentHash('/work/mine', reversed));
    expect(draftContentHash('/work/mine', files)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('differs for another folder with the very same files', () => {
    expect(draftContentHash('/work/mine', files)).not.toBe(draftContentHash('/work/other', files));
  });

  it('differs when a file changes by one byte, a name changes or a file is added', () => {
    const base = draftContentHash('/work/mine', files);
    const changed = new Map(files).set('images/a.png', Buffer.from([1, 2, 4]));
    const renamed = new Map(
      [...files].map(([name, data]) => [name.replace('a.png', 'b.png'), data]),
    );
    const added = new Map(files).set('LICENSE.txt', Buffer.from('x'));
    for (const other of [changed, renamed, added]) {
      expect(draftContentHash('/work/mine', other)).not.toBe(base);
    }
  });

  it('cannot be made to agree by moving bytes from a name to a file or from a file to the next', () => {
    const a = new Map<string, Uint8Array>([['a', Buffer.from('bc')]]);
    const b = new Map<string, Uint8Array>([['ab', Buffer.from('c')]]);
    expect(draftContentHash('/r', a)).not.toBe(draftContentHash('/r', b));
    const c = new Map<string, Uint8Array>([
      ['a', Buffer.from('x')],
      ['b', Buffer.from('y')],
    ]);
    const d = new Map<string, Uint8Array>([
      ['a', Buffer.from('xb')],
      ['', Buffer.from('y')],
    ]);
    expect(draftContentHash('/r', c)).not.toBe(draftContentHash('/r', d));
    // The end of a name is told by its length: two names cannot be told apart by moving a name's end.
    const g = new Map<string, Uint8Array>([
      ['x', Buffer.alloc(0)],
      ['y', Buffer.alloc(0)],
    ]);
    const h = new Map<string, Uint8Array>([['x\0\0\0\0y', Buffer.alloc(0)]]);
    expect(draftContentHash('/r', g)).not.toBe(draftContentHash('/r', h));
    // A file's content may hold what looks like the next file's length and name.
    const e = new Map<string, Uint8Array>([
      ['a', Buffer.from('X')],
      ['b', Buffer.alloc(0)],
    ]);
    const f = new Map<string, Uint8Array>([
      ['a', Buffer.concat([Buffer.from('X'), Buffer.from([0, 0, 0, 1]), Buffer.from('b')])],
    ]);
    expect(draftContentHash('/r', e)).not.toBe(draftContentHash('/r', f));
  });
});

/** A see-through picture of `width`×`height`, compressed as a drawing program saves it. */
function clearPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([length, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.alloc(height * (1 + width * 4)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('keeping a version of a folder as a draft', () => {
  it('makes no folder until the first draft is kept', async () => {
    const drafts = store();
    expect(await drafts.list(new Set())).toEqual([]);
    expect(await drafts.hashes()).toEqual([]);
    expect(await exists(path.join(root, 'library', 'style-drafts'))).toBe(false);
    await writeStyleFiles(path.join(root, 'mine'), comboManifest());
    await drafts.keep(await readPack(path.join(root, 'mine')), path.join(root, 'mine'));
    expect(await exists(path.join(root, 'library', 'style-drafts'))).toBe(true);
  });

  it("keeps an ordinary pack whose id is the folder's own with a namespace of the hash", async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeFramedFolder(folder);
    const pack = await readPack(folder);
    const kept = await drafts.keep(pack, folder);
    expect(draftHashOf(kept.id)).not.toBeNull();
    expect(kept.id).toBe(draftStyleId(draftContentHash(folder, pack.files), pack.pack.manifest.id));
    // The folder's own pack id is the rest of it.
    expect(kept.id.slice(kept.id.indexOf(':'))).toBe(
      pack.pack.manifest.id.slice(pack.pack.manifest.id.indexOf(':')),
    );
    const [listed] = await drafts.list(new Set());
    expect(listed!.sha256).toBe(kept.sha256);
    expect(listed!.manifest.id).toBe(kept.id);
    // Its files are served like an installed pack's: the pictures and the font are there.
    const inside = (await readdir(path.join(drafts.folder, kept.sha256))).sort();
    expect(inside).toEqual(['fonts', 'images', 'style.json']);
    // The archive is kept beside, for the layout presets that carry it.
    expect(await exists(drafts.archiveFile(kept.sha256))).toBe(true);
    expect(draftHashOf(kept.id)).toBe(draftContentHash(folder, pack.files).slice(0, 16));
  });

  it('keeps and finds a folder whose style.json starts with a byte order mark', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeStyleFiles(folder, comboManifest());
    const file = path.join(folder, 'style.json');
    await writeFile(file, `\uFEFF${await readFile(file, 'utf-8')}`);
    const pack = await readPack(folder);
    const kept = await drafts.keep(pack, folder);
    expect(await packIdIn(folder)).toBe(comboManifest().id);
    expect((await drafts.find(kept.id))?.pack.manifest.id).toBe(kept.id);
  });

  it('keeps a folder with a large see-through picture, which packs very small', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeFramedFolder(folder);
    const picture = clearPng(3840, 2160);
    await writeFile(path.join(folder, 'images', 'frame.png'), picture);
    const kept = await drafts.keep(await readPack(folder), folder);
    const served = await readFile(path.join(drafts.folder, kept.sha256, 'images', 'frame.png'));
    expect(Buffer.from(picture).equals(served)).toBe(true);
  });

  it('keeps the same content once, whoever asks and however often', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeFramedFolder(folder);
    const pack = await readPack(folder);
    const [first, second, third] = await Promise.all([
      drafts.keep(pack, folder),
      drafts.keep(pack, folder),
      drafts.keep(pack, folder),
    ]);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(await drafts.hashes()).toEqual([first.sha256]);
    expect(await readdir(drafts.folder)).toHaveLength(2);
  });

  it('keeps another draft for another content, and for another folder of the same files', async () => {
    const drafts = store();
    const one = path.join(root, 'one');
    const two = path.join(root, 'two');
    await writeStyleFiles(one, comboManifest(1));
    await writeStyleFiles(two, comboManifest(1));
    const a = await drafts.keep(await readPack(one), one);
    const b = await drafts.keep(await readPack(two), two);
    await writeStyleFiles(one, comboManifest(2));
    const c = await drafts.keep(await readPack(one), one);
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    expect(new Set([a.sha256, b.sha256, c.sha256]).size).toBe(3);
  });

  it('lists the drafts the page does not have, and warns once of one it cannot read', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeStyleFiles(folder, comboManifest(1));
    const a = await drafts.keep(await readPack(folder), folder);
    await writeStyleFiles(folder, comboManifest(2));
    const b = await drafts.keep(await readPack(folder), folder);
    expect((await drafts.list(new Set())).map((pack) => pack.manifest.id).sort()).toEqual(
      [a.id, b.id].sort(),
    );
    expect((await drafts.list(new Set([a.id]))).map((pack) => pack.manifest.id)).toEqual([b.id]);
    expect(await drafts.list(new Set([a.id, b.id]))).toEqual([]);
    // A folder that is not a pack is left out.
    await mkdir(path.join(drafts.folder, 'f'.repeat(64)));
    await writeFile(
      path.join(drafts.folder, 'f'.repeat(64), 'style.json'),
      '{"id":"draft-0123456789abcdef:combo.x"}',
    );
    expect((await drafts.list(new Set([a.id, b.id]))).length).toBe(0);
    await drafts.list(new Set([a.id]));
    await drafts.list(new Set([a.id]));
    expect(warnings.filter((message) => message.includes('ffffffffffff'))).toHaveLength(1);
    expect((await drafts.find(a.id))!.pack.sha256).toBe(a.sha256);
    expect(await drafts.find('draft-0000000000000000:combo.none')).toBeNull();
  });
});

describe('a draft that cannot be read once', () => {
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is listed and found again when it can be read, in the same run',
    async () => {
      const drafts = store();
      const folder = path.join(root, 'mine');
      await writeStyleFiles(folder, comboManifest(1));
      const kept = await drafts.keep(await readPack(folder), folder);
      // A store that has not looked at the draft before, as after a start.
      const fresh = store();
      const file = path.join(fresh.folder, kept.sha256, 'style.json');
      await chmod(file, 0o000);
      try {
        expect(await fresh.list(new Set())).toEqual([]);
        expect(await fresh.find(kept.id)).toBeNull();
      } finally {
        await chmod(file, 0o644);
      }
      expect((await fresh.list(new Set())).map((pack) => pack.manifest.id)).toEqual([kept.id]);
      expect((await fresh.find(kept.id))?.pack.sha256).toBe(kept.sha256);
    },
  );

  it('is left out for good when its files can never make a pack', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeStyleFiles(folder, comboManifest(1));
    const kept = await drafts.keep(await readPack(folder), folder);
    const fresh = store();
    await writeFile(path.join(fresh.folder, kept.sha256, 'style.json'), '{ not json');
    expect(await fresh.list(new Set())).toEqual([]);
    await writeFile(
      path.join(fresh.folder, kept.sha256, 'style.json'),
      JSON.stringify({ ...comboManifest(1), id: kept.id }),
    );
    // Said once and not looked at again: a kept draft never changes.
    expect(await fresh.list(new Set())).toEqual([]);
  });
});

describe('keeping drafts at the same moment', () => {
  it('keeps each content once and leaves no scratch behind', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    const packs = [];
    for (let n = 1; n <= 4; n++) {
      await writeStyleFiles(folder, comboManifest(n));
      packs.push(await readPack(folder));
    }
    const kept = await Promise.all(
      [...packs, ...packs, ...packs].map((pack) => drafts.keep(pack, folder)),
    );
    expect(new Set(kept.map((entry) => entry.sha256)).size).toBe(4);
    expect(await drafts.hashes()).toHaveLength(4);
    const names = await readdir(drafts.folder);
    expect(names.filter((name) => name.startsWith('.tmp-'))).toEqual([]);
  });
});

describe('where a draft is served and carried', () => {
  it("serves a draft's files under the same URLs as an installed pack's", async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeFramedFolder(folder);
    const kept = await drafts.keep(await readPack(folder), folder);
    const installed = path.join(root, 'styles');
    const roots = {
      songs: '',
      skins: '',
      replays: '',
      assets: '',
      pictures: '',
      builtinSkins: '',
      styles: installed,
      styleDrafts: drafts.folder,
      app: null,
      local: null,
    } satisfies OrdRoots;
    const image = (await readdir(path.join(drafts.folder, kept.sha256, 'images')))[0]!;
    const found = await resolveOrdUrl(`ord://style/${kept.sha256}/images/${image}`, roots);
    expect(found).toEqual({
      ok: true,
      filePath: path.join(drafts.folder, kept.sha256, 'images', image),
    });
    // A hash neither folder has is not found; an installed pack is looked for first.
    const missing = await resolveOrdUrl(`ord://style/${'a'.repeat(64)}/images/${image}`, roots);
    expect(missing).toMatchObject({ ok: false, status: 404 });
    const without = await resolveOrdUrl(`ord://style/${kept.sha256}/images/${image}`, {
      ...roots,
      styleDrafts: null,
    });
    expect(without).toMatchObject({ ok: false, status: 404 });
  });

  it('serves only the names a pack gives its files, whatever else the folder holds', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeFramedFolder(folder);
    const kept = await drafts.keep(await readPack(folder), folder);
    const roots = {
      songs: '',
      skins: '',
      replays: '',
      assets: '',
      pictures: '',
      builtinSkins: '',
      styles: null,
      styleDrafts: drafts.folder,
      app: null,
      local: null,
    } satisfies OrdRoots;
    const inside = path.join(drafts.folder, kept.sha256, 'images');
    for (const name of ['UPPER.png', '.hidden', 'two words.png', 'a.b.c', 'noextension']) {
      await writeFile(path.join(inside, name), 'x');
      const served = await resolveOrdUrl(
        `ord://style/${kept.sha256}/images/${encodeURIComponent(name)}`,
        roots,
      );
      expect(served, name).toMatchObject({ ok: false, status: 404 });
    }
    await writeFile(path.join(inside, 'fine-1.png'), 'x');
    expect(
      await resolveOrdUrl(`ord://style/${kept.sha256}/images/fine-1.png`, roots),
    ).toMatchObject({ ok: true });
    for (const tail of ['images', 'images/a/b.png', 'style.json', 'preview.png/x']) {
      expect(await resolveOrdUrl(`ord://style/${kept.sha256}/${tail}`, roots)).toMatchObject({
        ok: false,
      });
    }
  });

  it('is carried by a layout preset saved from a project that names it, and exported', async () => {
    const drafts = store();
    const folder = path.join(root, 'mine');
    await writeStyleFiles(folder, comboManifest(1));
    const kept = await drafts.keep(await readPack(folder), folder);
    const library = path.join(root, 'library');
    const layoutPresets = new LayoutPresetService({
      stylePacks: new StylePackService({
        folder: () => path.join(root, 'styles'),
        onChange: () => {},
        warn: () => {},
      }),
      drafts,
      libraryDir: () => library,
      skins: async () => [{ id: 'builtin:clean', name: 'Some Skin', author: '', builtin: true }],
      ffmpegReady: async () => false,
      onChange: () => {},
      warn: () => {},
    });
    const preset = layoutPresetWithPack({ id: kept.id, version: '1.0.1', sha256: kept.sha256 });
    const stored = await layoutPresets.save(null, preset);
    expect(stored.layoutPreset.stylePacks).toEqual([
      { id: kept.id, version: '1.0.1', sha256: kept.sha256 },
    ]);
    const out = path.join(root, 'out.ordlayout');
    await layoutPresets.exportFile(stored.id, ['tracks'], '', out);
    const preview = await layoutPresets.previewImport(out);
    expect(preview.layoutPreset.stylePacks).toEqual([
      { id: kept.id, version: '1.0.1', sha256: kept.sha256 },
    ]);
    // What was carried is the draft's file, byte for byte.
    expect((await readFile(out)).includes(await readFile(drafts.archiveFile(kept.sha256)))).toBe(
      true,
    );
  });
});
