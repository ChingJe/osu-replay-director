import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAYOUT_PRESET_LIMITS, MAX_ASSETS, STYLE_PACK_LIMITS } from '@ord/core';
import { OrdError } from '../src/errors.ts';
import { readLayoutPresetArchive } from '../src/layout-presets/archive.ts';
import { readProjectArchive } from '../src/projects/archive.ts';
import { readStylePackArchive } from '../src/style-packs/archive.ts';
import { makeTempRoot, makeZip, removeTempRoot } from './helpers.ts';
import type { ZipEntry } from '../../../test-support/archives.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

/** What a reader said about a file: the code and message of the refusal, or `ok`. */
async function outcome(read: (file: string) => Promise<unknown>, bytes: Uint8Array | null) {
  const file = path.join(root, 'in.zip');
  if (bytes !== null) await writeFile(file, bytes);
  try {
    const got = (await read(file)) as {
      ok?: boolean;
      errors?: { path: string; message: string }[];
    };
    // A style pack reader reports its refusals in the answer instead of throwing.
    if (got.ok === false)
      return `answer: ${got.errors!.map((e) => `${e.path} ${e.message}`).join(' | ')}`;
    return 'accepted';
  } catch (error) {
    return error instanceof OrdError
      ? `${error.code}: ${error.message}`
      : `other: ${String(error)}`;
  }
}

interface Reader {
  name: string;
  read: (file: string) => Promise<unknown>;
  manifest: string;
  /** The most entries it takes. */
  most: number;
  /** A manifest that is far larger than the format allows. */
  jsonLimit: number;
}

const READERS: Reader[] = [
  {
    name: 'layout preset',
    read: (file) => readLayoutPresetArchive(file),
    manifest: 'layout-preset.json',
    most: 1 + MAX_ASSETS + LAYOUT_PRESET_LIMITS.stylePacks,
    jsonLimit: LAYOUT_PRESET_LIMITS.jsonBytes,
  },
  {
    name: 'project',
    read: (file) => readProjectArchive(file),
    manifest: 'project.json',
    most: 3 + 100 + 2000,
    jsonLimit: 0,
  },
  {
    name: 'style pack',
    read: (file) => readStylePackArchive(file, null),
    manifest: 'style.json',
    most: STYLE_PACK_LIMITS.entries,
    jsonLimit: STYLE_PACK_LIMITS.jsonBytes,
  },
];

const entry = (
  name: string,
  data: string | Uint8Array = 'x',
  more: Partial<ZipEntry> = {},
): ZipEntry => ({
  name,
  data,
  ...more,
});

describe.each(READERS)('reading a $name file', (reader) => {
  const { read, manifest } = reader;
  const probe = async (bytes: Uint8Array | null) => outcome(read, bytes);

  it('says what it found when the file is missing or not a zip', async () => {
    expect(await probe(null)).toMatchSnapshot('missing');
    expect(await probe(Buffer.from('this is not a zip archive at all'))).toMatchSnapshot('not zip');
    expect(await probe(Buffer.alloc(0))).toMatchSnapshot('empty');
  });

  it('refuses an encrypted entry', async () => {
    expect(
      await probe(makeZip([entry(manifest, '{}', { flags: 1, deflate: true })])),
    ).toMatchSnapshot();
  });

  it('refuses a name that is not UTF-8', async () => {
    const bad = entry('x', 'x', { nameBytes: new Uint8Array([0x78, 0xff, 0xfe]) });
    expect(await probe(makeZip([entry(manifest, '{}'), bad]))).toMatchSnapshot();
  });

  it('refuses more entries than it can need, before looking at any name', async () => {
    const many = Array.from({ length: reader.most + 1 }, (_, i) => entry(`n${i}`));
    expect(await probe(makeZip(many))).toMatchSnapshot();
    const exactly = Array.from({ length: reader.most }, (_, i) => entry(`n${i}`));
    expect(await probe(makeZip(exactly))).toMatchSnapshot('at the limit');
  });

  it('refuses a name with no place, a folder, a symbolic link and a name used twice', async () => {
    const zips: Record<string, ZipEntry[]> = {
      escape: [entry(manifest), entry('../evil.png')],
      absolute: [entry(manifest), entry('/etc/passwd')],
      backslash: [entry(manifest), entry('a\\b.png')],
      folder: [entry(manifest), entry('images/')],
      link: [
        entry(manifest),
        entry('LICENSE.txt', '/etc/passwd', { externalAttributes: (0o120777 << 16) >>> 0 }),
      ],
      twice: [entry(manifest), entry(manifest)],
      none: [entry('LICENSE.txt')],
    };
    for (const [name, entries] of Object.entries(zips)) {
      expect(await probe(makeZip(entries)), name).toMatchSnapshot(name);
    }
  });

  it('refuses a size beyond the limit, a lie about the size and a bomb', async () => {
    const huge = entry(manifest, '{}', {
      deflate: true,
      declaredSize: (reader.jsonLimit || 3e9) + 1,
    });
    expect(await probe(makeZip([huge]))).toMatchSnapshot('huge');
    const lie = entry(manifest, 'x'.repeat(100), { deflate: true, declaredSize: 50 });
    expect(await probe(makeZip([lie]))).toMatchSnapshot('lie');
    const longer = entry(manifest, 'x'.repeat(100), { declaredSize: 200 });
    expect(await probe(makeZip([longer]))).toMatchSnapshot('longer');
  });

  it('refuses a manifest that is not text, not JSON or not what the format holds', async () => {
    expect(
      await probe(makeZip([entry(manifest, Buffer.from([0xff, 0xfe, 0x7b]))])),
    ).toMatchSnapshot('not text');
    expect(await probe(makeZip([entry(manifest, 'not json')]))).toMatchSnapshot('not json');
    expect(await probe(makeZip([entry(manifest, '[]')]))).toMatchSnapshot('array');
    expect(
      await probe(makeZip([entry(manifest, '{"format":"other","version":1}')])),
    ).toMatchSnapshot('other');
  });
});
