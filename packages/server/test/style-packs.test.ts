import { appendFile, mkdir, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STYLE_PACK_LIMITS } from '@ord/core';
import { sha256Hex } from '../../../test-support/hashes.ts';
import { makeGif, solidPng } from '../../../test-support/images.ts';
import {
  exampleManifest,
  fakeFont,
  framedPack,
  packPicture,
  paddedStyleJson,
  stylePackZip,
} from '../../../test-support/style-packs.ts';
import { StylePackService } from '../src/index.ts';
import { resolveOrdUrl } from '../src/ord-url.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const hooks = vi.hoisted(() => ({
  afterCopy: null as null | ((to: string) => Promise<void>),
  beforeIndexWrite: null as null | (() => void),
  indexReadFails: null as string | null,
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return {
    ...actual,
    copyFile: async (from: string, to: string, mode?: number) => {
      await actual.copyFile(from, to, mode);
      await hooks.afterCopy?.(to);
    },
    readFile: (async (...args: Parameters<typeof actual.readFile>) => {
      const code = hooks.indexReadFails;
      if (code !== null && String(args[0]).endsWith('index.json')) {
        hooks.indexReadFails = null;
        throw Object.assign(new Error(code), { code });
      }
      return actual.readFile(...args);
    }) as typeof actual.readFile,
  };
});

vi.mock('../src/fs/atomic-write.ts', async (original) => {
  const actual = await original<typeof import('../src/fs/atomic-write.ts')>();
  return {
    ...actual,
    writeFileAtomic: (...args: Parameters<typeof actual.writeFileAtomic>) => {
      hooks.beforeIndexWrite?.();
      return actual.writeFileAtomic(...args);
    },
  };
});

/** A format version later than any this program reads. */
const NEWER_FORMAT_VERSION = 99;

let root: string;
let changes: number;
let warnings: string[];

beforeEach(async () => {
  hooks.afterCopy = null;
  hooks.beforeIndexWrite = null;
  hooks.indexReadFails = null;
  root = await makeTempRoot();
  changes = 0;
  warnings = [];
});

afterEach(() => removeTempRoot(root));

function service(): StylePackService {
  return new StylePackService({
    folder: () => path.join(root, 'styles'),
    onChange: () => changes++,
    warn: (message) => warnings.push(message),
  });
}

async function write(name: string, bytes: Uint8Array): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  return file;
}

async function installFile(packs: StylePackService, file: string, replace = false) {
  const preview = await packs.preview(file);
  if (!preview.ok) throw new Error(preview.errors.join('; '));
  return packs.install(file, preview.sha256, replace);
}

/** The messages of a refused file. */
async function refusal(packs: StylePackService, bytes: Uint8Array): Promise<string[]> {
  const preview = await packs.preview(await write('bad.ordstyle', bytes));
  if (preview.ok) throw new Error('the file was accepted');
  return preview.errors;
}

describe('installing a style pack', () => {
  it('installs the example packs, lists them by name and derives their needs', async () => {
    const packs = service();
    const combo = await write('combo.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const hit = await write('hit.ordstyle', stylePackZip(exampleManifest('hit-error-game')));
    const installed = await installFile(packs, combo);
    await installFile(packs, hit);
    expect(installed.needs).toEqual(['hits']);
    expect(changes).toBe(2);
    expect((await packs.list()).map((pack) => pack.manifest.id)).toEqual([
      'example:hitError.game',
      'example:combo.pop',
    ]);
    // Kept by content: the file itself and its unpacked folder.
    const kept = await readdir(path.join(root, 'styles'));
    expect(kept).toContain(`${installed.sha256}.ordstyle`);
    expect(kept).toContain(installed.sha256);
    expect(kept).toContain('index.json');
    expect(await packs.get(installed.sha256)).toEqual(installed);
  });

  it('previews without writing anything', async () => {
    const packs = service();
    const file = await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const preview = await packs.preview(file);
    expect(preview).toMatchObject({
      ok: true,
      fileName: 'a.ordstyle',
      relation: 'new',
      installed: null,
      needs: ['hits'],
    });
    await expect(stat(path.join(root, 'styles'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps the pictures and fonts, served as ord://style', async () => {
    const packs = service();
    const { manifest, files } = framedPack();
    const installed = await installFile(
      packs,
      await write('f.ordstyle', stylePackZip(manifest, files)),
    );
    const roots = { styles: path.join(root, 'styles') } as never;
    const image = await resolveOrdUrl(`ord://style/${installed.sha256}/images/frame.png`, roots);
    expect(image).toMatchObject({ ok: true });
    const font = await resolveOrdUrl(`ord://style/${installed.sha256}/fonts/headline.woff2`, roots);
    expect(font).toMatchObject({ ok: true });
    for (const bad of [
      `ord://style/${installed.sha256}/style.json`,
      `ord://style/${installed.sha256}/images/../style.json`,
      `ord://style/${installed.sha256}/images/nothing.png`,
      `ord://style/${installed.sha256}`,
      'ord://style/abc/images/frame.png',
      `ord://style/${installed.sha256}/other/frame.png`,
    ]) {
      expect(await resolveOrdUrl(bad, roots), bad).toMatchObject({ ok: false });
    }
    expect(
      await resolveOrdUrl(`ord://style/${installed.sha256}/images/frame.png`, {} as never),
    ).toMatchObject({ ok: false });
  });

  it('refuses a pack that is not sound, listing every problem with its place', async () => {
    const packs = service();
    const manifest = exampleManifest('combo-pop');
    (manifest.params as Record<string, unknown>[])[0]!.default = 500;
    (manifest.root as Record<string, unknown>[])[0]!.x = 'nonsense';
    const errors = await refusal(packs, stylePackZip(manifest));
    expect(errors).toEqual([
      'params[0].default: 500 is outside 32–90',
      'root[0].x: "nonsense" is not a value a style pack can read',
    ]);
    expect(await packs.list()).toEqual([]);
  });

  it('refuses text that is not JSON, and an archive that is not a zip', async () => {
    const packs = service();
    expect(await refusal(packs, stylePackZip({}, [], '{ nope'))).toEqual([
      'style.json: is not valid JSON text',
    ]);
    expect(await refusal(packs, new TextEncoder().encode('not a zip'))).toEqual([
      '(file): it is not a zip archive',
    ]);
  });

  it('refuses names a pack may not have: other files, folders, paths that escape', async () => {
    const packs = service();
    const manifest = exampleManifest('combo-pop');
    for (const name of [
      '../evil.png',
      '/etc/passwd',
      'images/../../x.png',
      'scripts/run.js',
      'images/',
      'images\\a.png',
      'README.md',
    ]) {
      const errors = await refusal(packs, stylePackZip(manifest, [{ name, data: 'x' }]));
      expect(errors, name).toHaveLength(1);
      expect(errors[0], name).toMatch(/^\(file\): /);
    }
    await expect(readdir(path.join(root, 'styles'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readdir(root)).toEqual(['bad.ordstyle']);
  });

  it('refuses symbolic links, encrypted entries and a name used twice', async () => {
    const packs = service();
    const manifest = exampleManifest('combo-pop');
    expect(
      (
        await refusal(
          packs,
          stylePackZip(manifest, [
            { name: 'LICENSE.txt', data: 'x', externalAttributes: 0o120777 << 16 },
          ]),
        )
      )[0],
    ).toContain('is not a plain file');
    expect(
      (
        await refusal(
          packs,
          stylePackZip(manifest, [{ name: 'LICENSE.txt', data: 'x', flags: 1, deflate: true }]),
        )
      )[0],
    ).toContain('encrypted');
    expect(
      (
        await refusal(
          packs,
          stylePackZip(manifest, [
            { name: 'LICENSE.txt', data: 'x' },
            { name: 'LICENSE.txt', data: 'y' },
          ]),
        )
      )[0],
    ).toContain('listed twice');
  });

  it('refuses sizes beyond the limits and a lie about the size', async () => {
    const packs = service();
    const manifest = exampleManifest('combo-pop');
    const huge = await refusal(
      packs,
      stylePackZip(manifest, [
        {
          name: 'LICENSE.txt',
          data: 'x',
          deflate: true,
          declaredSize: STYLE_PACK_LIMITS.licenseBytes + 1,
        },
      ]),
    );
    expect(huge[0]).toContain('is larger than');
    const lie = await refusal(
      packs,
      stylePackZip(manifest, [
        { name: 'LICENSE.txt', data: 'x'.repeat(100), deflate: true, declaredSize: 50 },
      ]),
    );
    expect(lie).toHaveLength(1);
    const bomb = await refusal(
      packs,
      stylePackZip(manifest, [{ name: 'LICENSE.txt', data: 'a'.repeat(200_000), deflate: true }]),
    );
    expect(bomb[0]).toContain('unpacks to more than 100 times');
    const json = await refusal(
      packs,
      stylePackZip({}, [], ' '.repeat(STYLE_PACK_LIMITS.jsonBytes + 1)),
    );
    expect(json[0]).toContain('is larger than');
  });

  it('takes a style.json of 512 KB of version 6, and of 256 KB of a version before it', async () => {
    const packs = service();
    const { jsonBytes, jsonBytesBefore6 } = STYLE_PACK_LIMITS;
    const padded = (formatVersion: number, bytes: number) => {
      const manifest = { ...exampleManifest('combo-pop'), formatVersion };
      return stylePackZip(manifest, [], paddedStyleJson(manifest, bytes));
    };
    for (const [version, most] of [
      [5, jsonBytesBefore6],
      [6, jsonBytes],
    ] as const) {
      const file = await write(`v${version}.ordstyle`, padded(version, most));
      expect((await packs.preview(file)).ok, `version ${version}`).toBe(true);
      expect(await refusal(packs, padded(version, most + 1)), `version ${version}`).toEqual([
        `(file): style.json is larger than ${most} bytes`,
      ]);
    }
  });

  it('refuses more entries than a pack may have', async () => {
    const packs = service();
    const files = Array.from({ length: 33 }, (_, index) => ({
      name: `images/a${index}.png`,
      data: packPicture(),
    }));
    const errors = await refusal(packs, stylePackZip(exampleManifest('combo-pop'), files));
    expect(errors[0]).toContain('more than 32 images');
  });

  it('checks the pictures: structure, kind, size, still', async () => {
    const packs = service();
    const base = framedPack();
    const withImage = (data: Uint8Array, name = 'images/frame.png') =>
      stylePackZip(base.manifest, [{ name, data }, base.files[1]!]);
    expect(await refusal(packs, withImage(new TextEncoder().encode('not a picture')))).toEqual([
      expect.stringMatching(/^images\/frame\.png: /),
    ]);
    const colours = [
      [0, 0, 0, 255],
      [255, 255, 255, 255],
      [255, 0, 0, 255],
      [0, 0, 255, 255],
    ] as const;
    const gif = makeGif(2, 2, colours, [{ delayMs: 100, pixels: () => 1 }]);
    expect((await refusal(packs, withImage(gif)))[0]).toBe(
      'images/frame.png: is a gif picture, not a .png file',
    );
    // A PNG named .jpg.
    const renamed = framedPack();
    (renamed.manifest.assets as Record<string, { file: string }>).frame!.file = 'images/frame.jpg';
    expect(
      await refusal(
        packs,
        stylePackZip(renamed.manifest, [
          { name: 'images/frame.jpg', data: packPicture() },
          renamed.files[1]!,
        ]),
      ),
    ).toEqual(['images/frame.jpg: is a png picture, not a .jpg file']);
    // Too large a picture.
    const wide = solidPng(STYLE_PACK_LIMITS.imageSide + 1, 1, [0, 0, 0, 255]);
    expect((await refusal(packs, withImage(wide)))[0]).toMatch(
      /larger than 4096×4096|is larger|exceeds|too large/i,
    );
  });

  it('checks the fonts by their first bytes', async () => {
    const packs = service();
    const base = framedPack();
    const errors = await refusal(
      packs,
      stylePackZip(base.manifest, [
        base.files[0]!,
        { name: 'fonts/headline.woff2', data: fakeFont('ttf') },
      ]),
    );
    expect(errors).toEqual(['fonts/headline.woff2: is not a woff2 font file']);
  });

  it('accepts a preview picture of at most 640×360 and refuses a larger one', async () => {
    const packs = service();
    const manifest = exampleManifest('combo-pop');
    expect(
      (
        await packs.preview(
          await write(
            'p.ordstyle',
            stylePackZip(manifest, [
              { name: 'preview.png', data: solidPng(640, 360, [0, 0, 0, 255]) },
            ]),
          ),
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await refusal(
          packs,
          stylePackZip(manifest, [
            { name: 'preview.png', data: solidPng(641, 360, [0, 0, 0, 255]) },
          ]),
        )
      )[0],
    ).toContain('larger than 640×360');
  });
});

describe('versions and replacing', () => {
  it('compares the file with the installed pack', async () => {
    const packs = service();
    const v1 = await write('v1.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.1.0')));
    await installFile(packs, v1);
    const relation = async (version: string, tweak?: (m: Record<string, unknown>) => void) => {
      const manifest = exampleManifest('combo-pop', version);
      tweak?.(manifest);
      const preview = await packs.preview(
        await write(`${version}.ordstyle`, stylePackZip(manifest)),
      );
      return preview.ok ? [preview.relation, preview.installed?.version] : preview.errors;
    };
    expect(await relation('1.1.0')).toEqual(['same', '1.1.0']);
    expect(await relation('1.2.0')).toEqual(['newer', '1.1.0']);
    expect(await relation('1.0.9')).toEqual(['older', '1.1.0']);
    expect(await relation('1.1.0', (m) => (m.name = 'Pop 2'))).toEqual(['other', '1.1.0']);
    expect(await relation('1.10.0')).toEqual(['newer', '1.1.0']);
  });

  it('needs replace to take the place of another version, and keeps the old files', async () => {
    const packs = service();
    const old = await installFile(
      packs,
      await write('old.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.0.0'))),
    );
    const file = await write('new.ordstyle', stylePackZip(exampleManifest('combo-pop', '2.0.0')));
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error('bad');
    await expect(packs.install(file, preview.sha256, false)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect((await packs.list())[0]!.manifest.version).toBe('1.0.0');
    const replaced = await packs.install(file, preview.sha256, true);
    expect((await packs.list()).map((pack) => pack.manifest.version)).toEqual(['2.0.0']);
    // The older version stays, for a layout preset or a queued job that names its hash.
    expect((await packs.get(old.sha256)).manifest.version).toBe('1.0.0');
    expect(replaced.sha256).not.toBe(old.sha256);
  });

  it('installing the same file again changes nothing', async () => {
    const packs = service();
    const file = await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const first = await installFile(packs, file);
    expect(await installFile(packs, file)).toEqual(first);
    expect(await packs.list()).toHaveLength(1);
  });

  it.each([
    ['lost a file', (file: string) => rm(file)],
    ['has a damaged file', (file: string) => writeFile(file, '{')],
  ])('installing the same file again repairs a kept pack that %s', async (_name, damage) => {
    const file = await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const installed = await installFile(service(), file);
    await damage(path.join(root, 'styles', installed.sha256, 'style.json'));
    expect(await service().list()).toEqual([]);
    const packs = service();
    await installFile(packs, file, true);
    expect((await packs.list()).map((pack) => pack.sha256)).toEqual([installed.sha256]);
    const left = (await readdir(path.join(root, 'styles'))).filter((name) => name.startsWith('.'));
    expect(left).toEqual([]);
  });

  it('installing the same file again repairs a damaged copy of the file it keeps', async () => {
    const bytes = stylePackZip(exampleManifest('combo-pop'));
    const file = await write('a.ordstyle', bytes);
    const installed = await installFile(service(), file);
    const kept = path.join(root, 'styles', `${installed.sha256}.ordstyle`);
    expect(await readFile(kept)).toEqual(Buffer.from(bytes));
    await writeFile(kept, 'not a style pack');
    await installFile(service(), file, true);
    expect(await readFile(kept)).toEqual(Buffer.from(bytes));
  });

  it('installs and lists a pack whose style.json starts with a byte order mark', async () => {
    const packs = service();
    const manifest = exampleManifest('combo-pop');
    const file = await write(
      'a.ordstyle',
      stylePackZip(manifest, [], `\uFEFF${JSON.stringify(manifest)}`),
    );
    expect((await installFile(packs, file)).manifest.id).toBe(manifest.id);
    expect((await service().list()).map((pack) => pack.manifest.id)).toEqual([manifest.id]);
    expect(warnings).toEqual([]);
  });

  it('refuses a file that changed after its preview, installing nothing', async () => {
    const packs = service();
    const file = await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error('bad');
    await writeFile(file, stylePackZip(exampleManifest('combo-pop', '9.0.0')));
    await expect(packs.install(file, preview.sha256, false)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringContaining('changed after'),
    });
    expect(await packs.list()).toEqual([]);
    expect(
      (await readdir(path.join(root, 'styles'))).filter((name) => name.startsWith('.tmp-')),
    ).toEqual([]);
  });

  it('installs nothing from a bad file even when previewed as sound before it changed', async () => {
    const packs = service();
    const file = await write('a.ordstyle', stylePackZip({}, [], '{'));
    await expect(packs.install(file, sha256Hex(await readFile(file)), false)).rejects.toMatchObject(
      { code: 'BAD_REQUEST' },
    );
    expect(await packs.list()).toEqual([]);
  });
});

describe('removing a pack', () => {
  it('uninstalls it and keeps its files for what names its hash', async () => {
    const packs = service();
    const installed = await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop'))),
    );
    await packs.remove('example:combo.pop');
    expect(await packs.list()).toEqual([]);
    expect(changes).toBe(2);
    expect((await packs.get(installed.sha256)).manifest.id).toBe('example:combo.pop');
    await expect(packs.remove('example:combo.pop')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('a damaged store', () => {
  it.each(['EBUSY', 'EMFILE'])(
    'keeps the list as it is when one read of it fails with %s',
    async (code) => {
      const packs = service();
      for (const version of ['2.0.0', '1.0.0']) {
        const file = await write(
          `combo-${version}.ordstyle`,
          stylePackZip(exampleManifest('combo-pop', version)),
        );
        await installFile(packs, file, true);
      }
      const listed = async () => (await packs.list()).map((pack) => pack.manifest.version);
      expect(await listed()).toEqual(['1.0.0']);
      hooks.indexReadFails = code;
      await expect(packs.list()).rejects.toBeDefined();
      expect(await listed()).toEqual(['1.0.0']);
      expect(await stat(path.join(root, 'styles', 'index.json.bad')).catch(() => null)).toBeNull();
    },
  );

  it('makes the list again when it is a folder', async () => {
    const packs = service();
    const file = await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const installed = await installFile(packs, file);
    const index = path.join(root, 'styles', 'index.json');
    await rm(index);
    await mkdir(index);
    expect((await packs.list()).map((pack) => pack.sha256)).toEqual([installed.sha256]);
    expect((await stat(`${index}.bad`)).isDirectory()).toBe(true);
    expect(JSON.parse(await readFile(index, 'utf-8')).installed).toEqual({
      [installed.manifest.id]: installed.sha256,
    });
  });

  it('starts with no packs when the list is unreadable, and skips a pack whose files are gone', async () => {
    const packs = service();
    const installed = await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop'))),
    );
    await writeFile(path.join(root, 'styles', `${installed.sha256}`, 'style.json'), '{');
    expect(await packs.list()).toEqual([]);
    expect(warnings.some((message) => message.includes('could not be read'))).toBe(true);
    await writeFile(path.join(root, 'styles', 'index.json'), 'nonsense');
    expect(await packs.list()).toEqual([]);
  });

  it('says that an installed pack newer than this version needs an update, when it is not used', async () => {
    const packs = service();
    const installed = await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop'))),
    );
    // What a later version of the program left in the folder the two versions share.
    await writeFile(
      path.join(root, 'styles', installed.sha256, 'style.json'),
      JSON.stringify({
        ...exampleManifest('combo-pop'),
        formatVersion: NEWER_FORMAT_VERSION,
        motion: { speed: 2 },
      }),
    );
    expect(await packs.list()).toEqual([]);
    expect(warnings).toEqual([
      `The style pack ${installed.sha256.slice(0, 12)} is no longer sound (formatVersion: This style pack needs a newer version of osu-replay-director); it is not used.`,
    ]);
  });

  it('refuses a hash that is not one', async () => {
    const packs = service();
    expect(() => packs.directory('../x')).toThrow();
    expect(() => packs.archiveFile('abc')).toThrow();
    await mkdir(path.join(root, 'styles'), { recursive: true });
    await expect(packs.get('0'.repeat(64))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('a file that is too large, or that changes while it is installed', () => {
  it('is refused by its size before it is read', async () => {
    const packs = service();
    const file = path.join(root, 'big.ordstyle');
    const handle = await open(file, 'w');
    await handle.truncate(STYLE_PACK_LIMITS.zipBytes + 1);
    await handle.close();
    const preview = await packs.preview(file);
    expect(preview).toMatchObject({
      ok: false,
      errors: [expect.stringContaining('is larger than')],
    });
  });

  it('is not kept when the copy differs from the file that was checked', async () => {
    const packs = service();
    const file = await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop')));
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error('bad');
    hooks.afterCopy = async (to) => appendFile(to, 'tampered');
    await expect(packs.install(file, preview.sha256, false)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: expect.stringContaining('changed while'),
    });
    hooks.afterCopy = null;
    expect(await packs.list()).toEqual([]);
    await expectNoLeftovers();
  });
});

/** The folder holds no scratch folder or temporary file. */
async function expectNoLeftovers(): Promise<void> {
  const names = await readdir(path.join(root, 'styles')).catch(() => []);
  expect(names.filter((name) => name.includes('.tmp-'))).toEqual([]);
}

describe('an install that fails part way', () => {
  it('leaves the list as it was and no scratch files when the copy fails', async () => {
    const packs = service();
    await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.0.0'))),
    );
    const before = await readFile(path.join(root, 'styles', 'index.json'), 'utf-8');
    const file = await write('b.ordstyle', stylePackZip(exampleManifest('combo-pop', '2.0.0')));
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error('bad');
    hooks.afterCopy = async () => {
      throw new Error('disk full');
    };
    await expect(packs.install(file, preview.sha256, true)).rejects.toThrow('disk full');
    hooks.afterCopy = null;
    expect(await readFile(path.join(root, 'styles', 'index.json'), 'utf-8')).toBe(before);
    expect((await packs.list())[0]!.manifest.version).toBe('1.0.0');
    await expectNoLeftovers();
  });

  it('leaves the list as it was when the list cannot be written', async () => {
    const packs = service();
    await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.0.0'))),
    );
    const before = await readFile(path.join(root, 'styles', 'index.json'), 'utf-8');
    const file = await write('b.ordstyle', stylePackZip(exampleManifest('combo-pop', '2.0.0')));
    const preview = await packs.preview(file);
    if (!preview.ok) throw new Error('bad');
    hooks.beforeIndexWrite = () => {
      throw new Error('no space');
    };
    await expect(packs.install(file, preview.sha256, true)).rejects.toThrow('no space');
    hooks.beforeIndexWrite = null;
    expect(await readFile(path.join(root, 'styles', 'index.json'), 'utf-8')).toBe(before);
    expect((await packs.list())[0]!.manifest.version).toBe('1.0.0');
    await expectNoLeftovers();
  });
});

describe('a list that cannot be read', () => {
  it('is kept as index.json.bad and made again from the packs kept', async () => {
    const packs = service();
    await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.0.0'))),
    );
    const newer = await installFile(
      packs,
      await write('b.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.2.0'))),
      true,
    );
    const hit = await installFile(
      packs,
      await write('h.ordstyle', stylePackZip(exampleManifest('hit-error-game'))),
    );
    const index = path.join(root, 'styles', 'index.json');
    await writeFile(index, 'garbage');
    const listed = await packs.list();
    expect(listed.map((pack) => pack.sha256).sort()).toEqual([newer.sha256, hit.sha256].sort());
    expect(await readFile(`${index}.bad`, 'utf-8')).toBe('garbage');
    expect(JSON.parse(await readFile(index, 'utf-8')).installed['example:combo.pop']).toBe(
      newer.sha256,
    );
    expect(warnings.some((message) => message.includes('index.json.bad'))).toBe(true);
  });

  it('is read as it is when an editor put a byte order mark in front of it', async () => {
    const packs = service();
    const older = await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.0.0'))),
    );
    await installFile(
      packs,
      await write('b.ordstyle', stylePackZip(exampleManifest('combo-pop', '1.2.0'))),
      true,
    );
    const index = path.join(root, 'styles', 'index.json');
    const list = { version: 1, installed: { 'example:combo.pop': older.sha256 } };
    await writeFile(index, `\uFEFF${JSON.stringify(list)}`);
    expect((await packs.list()).map((pack) => pack.sha256)).toEqual([older.sha256]);
    expect(await stat(`${index}.bad`).catch(() => null)).toBeNull();
  });

  it('warns about a list entry that is another pack than its id says', async () => {
    const packs = service();
    const a = await installFile(
      packs,
      await write('a.ordstyle', stylePackZip(exampleManifest('combo-pop'))),
    );
    const index = path.join(root, 'styles', 'index.json');
    await writeFile(
      index,
      JSON.stringify({ version: 1, installed: { 'example:pp.other': a.sha256 } }),
    );
    expect(await packs.list()).toEqual([]);
    expect(warnings.some((message) => message.includes('example:pp.other'))).toBe(true);
  });
});
