/**
 * A full drive or a refused permission while a layout preset, a style pack or a project archive
 * is read or written is reported as that (and what was left undone), never as a damaged file.
 * The failures are injected into the file calls; no disk is filled.
 */
import { chmod, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutPresetArchive } from '../../../test-support/layout-preset-archives.ts';
import {
  layoutPresetWithAsset,
  layoutPresetWithPack,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import { exampleManifest, stylePackZip } from '../../../test-support/style-packs.ts';
import { StylePackService } from '../src/index.ts';
import {
  readLayoutPresetArchive,
  writeLayoutPresetArchive,
} from '../src/layout-presets/archive.ts';
import { readProjectArchive, writeProjectArchive } from '../src/projects/archive.ts';
import { readStylePackArchive } from '../src/style-packs/archive.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const injected = vi.hoisted(() => ({
  /** The errno code the next matching call fails with; the match is on the file's name. */
  open: null as null | { code: string; match: RegExp },
  copyFile: null as null | { code: string },
  /** Like `open`, for the calls that write a whole file at once. */
  writeFile: null as null | { code: string; match: RegExp },
  /** Like `open`, for removing a file. */
  rm: null as null | { code: string; match: RegExp },
}));

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const failure = (code: string) =>
    Object.assign(new Error(`${code}: injected`), { code, syscall: 'open' });
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const plan = injected.open;
      if (plan?.match.test(String(args[0]))) throw failure(plan.code);
      return actual.open(...args);
    },
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      const plan = injected.writeFile;
      if (plan?.match.test(String(args[0]))) throw failure(plan.code);
      return actual.writeFile(...args);
    },
    rm: async (...args: Parameters<typeof actual.rm>) => {
      const plan = injected.rm;
      if (plan?.match.test(String(args[0]))) throw failure(plan.code);
      return actual.rm(...args);
    },
    copyFile: async (...args: Parameters<typeof actual.copyFile>) => {
      if (injected.copyFile !== null) throw failure(injected.copyFile.code);
      return actual.copyFile(...args);
    },
  };
});

let root: string;
beforeEach(async () => {
  injected.open = null;
  injected.copyFile = null;
  injected.writeFile = null;
  injected.rm = null;
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

it('writes a layout preset under the longest name a file can have', async () => {
  const name = `${'譜'.repeat(81)}.ordlayout`;
  await writeLayoutPresetArchive(path.join(root, name), sampleLayoutPreset(), () => '');
  expect(await readdir(root)).toEqual([name]);
});

const NO_SPACE = { code: 'NO_SPACE', message: /ran out of space/ };
const DENIED = { code: 'WRITE_FAILED', message: /permission denied/ };

/** A file nobody may read (a refused permission shows when it is opened). */
async function unreadable(name: string, bytes: Uint8Array): Promise<string> {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  await chmod(file, 0o000);
  return file;
}

const posixIt = process.platform === 'win32' || process.getuid?.() === 0 ? it.skip : it;

describe('a layout preset archive', () => {
  const bytes = layoutPresetArchive(sampleLayoutPreset());

  posixIt('says a refused permission when it cannot be opened', async () => {
    const file = await unreadable('a.ordlayout', bytes);
    await expect(readLayoutPresetArchive(file)).rejects.toMatchObject(DENIED);
  });

  posixIt('words a refusal of the archive as a read, not as a write', async () => {
    const file = await unreadable('a2.ordlayout', bytes);
    await expect(readLayoutPresetArchive(file)).rejects.toMatchObject({
      message: expect.stringMatching(/^A file could not be read \(permission denied\); /),
    });
  });

  it('says the drive is full when a file taken out of it cannot be written', async () => {
    const pack = stylePackZip(exampleManifest('combo-pop', '1.0.0'));
    const preset = layoutPresetWithPack({
      id: 'example:combo.pop',
      version: '1.0.0',
      sha256: (await import('node:crypto')).createHash('sha256').update(pack).digest('hex'),
    });
    const file = path.join(root, 'b.ordlayout');
    await writeFile(
      file,
      layoutPresetArchive(preset, new Map(), [], new Map([[preset.stylePacks[0]!.sha256, pack]])),
    );
    injected.open = { code: 'ENOSPC', match: /staged\.ordstyle$/ };
    await expect(
      readLayoutPresetArchive(file, undefined, undefined, () => path.join(root, 'staged.ordstyle')),
    ).rejects.toMatchObject(NO_SPACE);
  });

  it('says the drive is full when the file to write cannot be created', async () => {
    injected.open = { code: 'ENOSPC', match: /\.ord-tmp-/ };
    await expect(
      writeLayoutPresetArchive(path.join(root, 'out.ordlayout'), sampleLayoutPreset(), () => ''),
    ).rejects.toMatchObject(NO_SPACE);
  });

  it('tells the failed write, and warns of a half-written file it cannot remove', async () => {
    injected.rm = { code: 'EPERM', match: /\.ord-tmp-/ };
    const warnings: string[] = [];
    await expect(
      writeLayoutPresetArchive(
        path.join(root, 'out.ordlayout'),
        layoutPresetWithAsset(),
        () => path.join(root, 'missing.png'),
        undefined,
        (message) => warnings.push(message),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(warnings).toEqual([
      expect.stringMatching(/half-written file out\.ordlayout\.ord-tmp-.* could not be removed/),
    ]);
  });

  it('still says a damaged file is damaged, or not an archive', async () => {
    const file = path.join(root, 'c.ordlayout');
    await writeFile(file, 'not a zip');
    await expect(readLayoutPresetArchive(file)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
      message: expect.stringMatching(/not a zip archive/),
    });
    const truncated = path.join(root, 'd.ordlayout');
    await writeFile(truncated, bytes.subarray(0, bytes.length - 10));
    await expect(readLayoutPresetArchive(truncated)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
    });
  });
});

describe('a style pack archive', () => {
  const pack = stylePackZip(exampleManifest('combo-pop', '1.0.0'));

  posixIt('says a refused permission when it cannot be read', async () => {
    const file = await unreadable('a.ordstyle', pack);
    await expect(readStylePackArchive(file, null)).rejects.toMatchObject(DENIED);
  });

  it('says the drive is full when a file taken out of it cannot be written', async () => {
    const file = path.join(root, 'b.ordstyle');
    await writeFile(file, pack);
    const stage = path.join(root, 'stage');
    await mkdir(stage);
    injected.open = { code: 'ENOSPC', match: /stage/ };
    await expect(readStylePackArchive(file, stage)).rejects.toMatchObject(NO_SPACE);
  });

  it('says the drive is full when the installer cannot keep the file', async () => {
    const file = path.join(root, 'c.ordstyle');
    await writeFile(file, pack);
    const service = new StylePackService({
      folder: () => path.join(root, 'styles'),
      onChange: () => {},
      warn: () => {},
    });
    const preview = await service.preview(file);
    if (!preview.ok) throw new Error(preview.errors.join(', '));
    injected.copyFile = { code: 'ENOSPC' };
    await expect(service.install(file, preview.sha256, false)).rejects.toMatchObject(NO_SPACE);
    injected.copyFile = null;
    expect((await service.list()).length).toBe(0);
    // The folder the install made is taken away again: nothing is left that no index names.
    expect(
      (await readdir(path.join(root, 'styles'))).filter((name) => name !== 'index.json'),
    ).toEqual([]);
  });

  it('leaves no folder behind when the list of installed packs cannot be written', async () => {
    const file = path.join(root, 'f.ordstyle');
    await writeFile(file, pack);
    const service = new StylePackService({
      folder: () => path.join(root, 'styles-f'),
      onChange: () => {},
      warn: () => {},
    });
    const preview = await service.preview(file);
    if (!preview.ok) throw new Error(preview.errors.join(', '));
    injected.writeFile = { code: 'ENOSPC', match: /index\.json/ };
    await expect(service.install(file, preview.sha256, false)).rejects.toMatchObject(NO_SPACE);
    injected.writeFile = null;
    expect((await readdir(path.join(root, 'styles-f'))).filter((n) => n !== 'index.json')).toEqual(
      [],
    );
  });

  posixIt(
    'says a refused read of a preview left the pack unpreviewed, and of an install that nothing was installed',
    async () => {
      const file = await unreadable('e.ordstyle', pack);
      await expect(readStylePackArchive(file, null)).rejects.toMatchObject({
        ...DENIED,
        message: expect.stringMatching(
          /could not be read \(permission denied\); the style pack was not previewed\./,
        ),
      });
      const stage = path.join(root, 'stage-e');
      await mkdir(stage);
      await expect(readStylePackArchive(file, stage)).rejects.toMatchObject({
        ...DENIED,
        message: expect.stringMatching(/nothing was installed\./),
      });
    },
  );

  it('still says a file that is not an archive is not one', async () => {
    const file = path.join(root, 'd.ordstyle');
    await writeFile(file, 'not a zip');
    expect(await readStylePackArchive(file, null)).toMatchObject({
      ok: false,
      errors: [{ message: 'it is not a zip archive' }],
    });
  });
});

describe('a project archive', () => {
  it('tells the failed write, and warns of a half-written file it cannot remove', async () => {
    injected.rm = { code: 'EPERM', match: /\.ord-tmp-/ };
    const warnings: string[] = [];
    await expect(
      writeProjectArchive(
        path.join(root, 'out.ordproject'),
        { assets: [], replay: { bytes: 1, sha256: '' }, beatmapSet: null } as never,
        {
          asset: () => '',
          replay: () => null,
          beatmapSet: null,
          website: () => '',
          warn: (message) => warnings.push(message),
        },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(warnings).toEqual([
      expect.stringMatching(/half-written file out\.ordproject\.ord-tmp-.* could not be removed/),
    ]);
  });

  posixIt('says a refused permission when it cannot be opened', async () => {
    const file = await unreadable('a.ordproject', layoutPresetArchive(sampleLayoutPreset()));
    await expect(readProjectArchive(file)).rejects.toMatchObject(DENIED);
  });

  it('says the drive is full when the file to write cannot be created', async () => {
    injected.open = { code: 'ENOSPC', match: /\.ord-tmp-/ };
    await expect(
      writeProjectArchive(path.join(root, 'out.ordproject'), {} as never, {
        asset: () => '',
        replay: () => null,
        beatmapSet: null,
        website: () => '',
      }),
    ).rejects.toMatchObject(NO_SPACE);
  });
});
