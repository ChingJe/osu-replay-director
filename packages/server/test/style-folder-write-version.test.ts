/**
 * Putting a version back into a folder: the order of the writes, what is never overwritten or
 * removed (a save made after the folder was read), and names that differ only in case.
 */
import { chmod, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { framedPack, packPicture } from '../../../test-support/style-packs.ts';
import { caseInsensitiveAt } from '../src/installs/folder-overlap.ts';
import { readStyleFolder } from '../src/style-packs/folder.ts';
import {
  WriteProblem,
  planNames,
  snapshotPackFiles,
  writeVersionInto,
} from '../src/style-folders/write-version.ts';
import type { WriteHooks } from '../src/style-folders/write-version.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'mine');
});
afterEach(() => removeTempRoot(root));

/** The framed pack of the tests as a map of files, its version `1.0.<n>` and the frame picture `side` pixels wide. */
function framed(n: number, side = 8): Map<string, Uint8Array> {
  const { manifest, files } = framedPack();
  manifest.version = `1.0.${n}`;
  const map = new Map<string, Uint8Array>();
  for (const entry of files) {
    map.set(entry.name, entry.name.endsWith('.png') ? packPicture(side) : Buffer.from(entry.data));
  }
  map.set('style.json', Buffer.from(JSON.stringify(manifest, null, 2)));
  return map;
}

/** Writes `files` into the folder, as a person's editor would. */
async function lay(files: ReadonlyMap<string, Uint8Array>): Promise<void> {
  for (const [name, data] of files) {
    await mkdir(path.dirname(path.join(folder, ...name.split('/'))), { recursive: true });
    await writeFile(path.join(folder, ...name.split('/')), data);
  }
}

const text = (name: string): Promise<string> =>
  readFile(path.join(folder, ...name.split('/')), 'utf-8');

/** The names the folder holds below `images` and `fonts` and at its top, sorted. */
async function names(): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isFile()) found.push(entry.name);
    else {
      for (const inner of await readdir(path.join(folder, entry.name))) {
        found.push(`${entry.name}/${inner}`);
      }
    }
  }
  return found.sort();
}

describe('which names are one under another case', () => {
  const version = ['fonts/a.ttf', 'images/glow.png', 'style.json'];

  it('renames a file to the version spelling on a disk that does not tell case apart, and removes no such file', () => {
    expect(planNames(version, ['images/glow.PNG', 'style.json', 'fonts/a.ttf'], true)).toEqual({
      renames: [{ from: 'images/glow.PNG', to: 'images/glow.png' }],
      surplus: [],
    });
    expect(planNames(version, ['Style.json'], true)).toEqual({
      renames: [{ from: 'Style.json', to: 'style.json' }],
      surplus: [],
    });
  });

  it('counts such a file as surplus on a disk that tells case apart, where it is another file', () => {
    expect(planNames(version, ['images/glow.PNG', 'style.json'], false)).toEqual({
      renames: [],
      surplus: ['images/glow.PNG'],
    });
  });

  it('keeps what is not the version under any case as surplus, and an exact name as it is, on both', () => {
    for (const insensitive of [true, false]) {
      expect(planNames(version, ['images/other.png', 'images/glow.png'], insensitive)).toEqual({
        renames: [],
        surplus: ['images/other.png'],
      });
    }
    expect(planNames([], [], true)).toEqual({ renames: [], surplus: [] });
  });
});

describe('writing a version', () => {
  it('writes pictures and fonts first, style.json after them, and removes what the version lacks last', async () => {
    const old = framed(1, 8);
    old.set('images/old.png', packPicture(4));
    await lay(old);
    const seen = await snapshotPackFiles(folder);
    const points: string[] = [];
    const hooks: WriteHooks = { at: (point) => void points.push(point) };
    const outcome = await writeVersionInto(folder, framed(2, 12), seen, { hooks });
    expect(outcome).toEqual({ status: 'written' });
    expect(points.filter((point) => point.startsWith('before:'))).toEqual([
      'before:put:fonts/headline.woff2',
      'before:put:images/frame.png',
      'before:put:style.json',
      'before:remove:images/old.png',
    ]);
    expect(await names()).toEqual(['fonts/headline.woff2', 'images/frame.png', 'style.json']);
    expect(await text('style.json')).toBe(Buffer.from(framed(2).get('style.json')!).toString());
    expect(await readFile(path.join(folder, 'images', 'frame.png'))).toEqual(
      Buffer.from(packPicture(12)),
    );
  });

  it('writes a file that changes through a temporary file, so the old one is whole until the rename', async () => {
    await lay(framed(1));
    const seen = await snapshotPackFiles(folder);
    const during: { points: string[]; left: string[]; style: string }[] = [];
    await writeVersionInto(folder, framed(2), seen, {
      hooks: {
        async at(point) {
          if (point !== 'beforeRename:style.json') return;
          during.push({
            points: [point],
            left: (await readdir(folder)).filter((name) => name.endsWith('.tmp')),
            style: await text('style.json'),
          });
        },
      },
    });
    expect(during).toHaveLength(1);
    // The new bytes sit in a temporary file; style.json still holds the old ones.
    expect(during[0]!.left).toHaveLength(1);
    expect(during[0]!.style).toBe(Buffer.from(framed(1).get('style.json')!).toString());
    expect(await readdir(folder)).not.toContain(during[0]!.left[0]);
  });

  it('does not write a file that holds the bytes already', async () => {
    await lay(framed(1));
    const seen = await snapshotPackFiles(folder);
    const points: string[] = [];
    await writeVersionInto(folder, framed(2), seen, { hooks: { at: (p) => void points.push(p) } });
    // Only style.json differs between the two versions: it alone is written through a temporary file.
    expect(points.filter((point) => point.startsWith('beforeRename:'))).toEqual([
      'beforeRename:style.json',
    ]);
  });

  it('leaves the files it is not about as they are', async () => {
    await lay(framed(1));
    await writeFile(path.join(folder, 'GUIDE.md'), 'guide');
    await mkdir(path.join(folder, 'schema'));
    await writeFile(path.join(folder, 'schema', 's.json'), '{}');
    await writeFile(path.join(folder, 'images', 'notes.txt'), 'x');
    const seen = await snapshotPackFiles(folder);
    expect([...seen.keys()].sort()).toEqual([
      'fonts/headline.woff2',
      'images/frame.png',
      'style.json',
    ]);
    await writeVersionInto(folder, framed(2), seen);
    expect(await text('GUIDE.md')).toBe('guide');
    expect(await text('schema/s.json')).toBe('{}');
    expect(await text('images/notes.txt')).toBe('x');
  });

  it('refuses a name that is a folder, a missing root and a root that is no folder, naming them', async () => {
    await lay(framed(1));
    await rm(path.join(folder, 'images', 'frame.png'));
    await mkdir(path.join(folder, 'images', 'frame.png'));
    await expect(writeVersionInto(folder, framed(2), new Map())).rejects.toMatchObject({
      name: 'WriteProblem',
      message: 'images/frame.png: is not a plain file',
    });
    await expect(
      writeVersionInto(path.join(root, 'nowhere'), framed(2), new Map()),
    ).rejects.toThrow(WriteProblem);
    await writeFile(path.join(root, 'a-file'), 'x');
    await expect(
      writeVersionInto(path.join(root, 'a-file'), framed(2), new Map()),
    ).rejects.toMatchObject({
      message: '.: is not a folder any more',
    });
    expect(await text('style.json')).toBe(Buffer.from(framed(1).get('style.json')!).toString());
  });
});

describe('what was saved after the folder was read', () => {
  async function laid(): Promise<{ seen: Map<string, string>; v1: Map<string, Uint8Array> }> {
    const v1 = framed(1);
    v1.set('images/old.png', packPicture(4));
    await lay(v1);
    return { seen: await snapshotPackFiles(folder), v1 };
  }

  it('is not replaced when style.json is saved between the read and its write, and is answered as changed', async () => {
    const { seen } = await laid();
    const saved = JSON.stringify({ saved: 'after the read' });
    const outcome = await writeVersionInto(folder, framed(2, 12), seen, {
      hooks: {
        async at(point) {
          if (point === 'before:put:style.json')
            await writeFile(path.join(folder, 'style.json'), saved);
        },
      },
    });
    expect(outcome).toEqual({ status: 'changed', file: 'style.json' });
    expect(await text('style.json')).toBe(saved);
    // Nothing is removed once the write stopped.
    expect(await names()).toContain('images/old.png');
  });

  it('is not replaced when it is saved just before the rename of the temporary file', async () => {
    const { seen } = await laid();
    const saved = JSON.stringify({ saved: 'at the last moment' });
    const outcome = await writeVersionInto(folder, framed(2), seen, {
      hooks: {
        async at(point) {
          if (point === 'beforeRename:style.json') {
            await writeFile(path.join(folder, 'style.json'), saved);
          }
        },
      },
    });
    expect(outcome).toEqual({ status: 'changed', file: 'style.json' });
    expect(await text('style.json')).toBe(saved);
    expect((await readdir(folder)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('leaves the folder alone when something differs before the first change, pictures included', async () => {
    const { seen } = await laid();
    const saved = packPicture(20);
    const outcome = await writeVersionInto(folder, framed(2, 12), seen, {
      hooks: {
        async at(point) {
          if (point === 'start') await writeFile(path.join(folder, 'images', 'frame.png'), saved);
        },
      },
    });
    expect(outcome.status).toBe('changed');
    expect(await readFile(path.join(folder, 'images', 'frame.png'))).toEqual(Buffer.from(saved));
    expect(await text('style.json')).toBe(Buffer.from(framed(1).get('style.json')!).toString());
    expect(await names()).toContain('images/old.png');
  });

  it('keeps a picture added before the files are listed, and one added after', async () => {
    const { seen } = await laid();
    const early = await writeVersionInto(folder, framed(2), seen, {
      hooks: {
        async at(point) {
          if (point === 'start')
            await writeFile(path.join(folder, 'images', 'extra.png'), packPicture(3));
        },
      },
    });
    // The added file is not the version's and was not seen: the write stops, nothing is removed.
    expect(early).toEqual({ status: 'changed', file: 'images/extra.png' });
    expect(await names()).toEqual(expect.arrayContaining(['images/extra.png', 'images/old.png']));
    const fresh = await snapshotPackFiles(folder);
    await writeFile(path.join(folder, 'images', 'late.png'), packPicture(5));
    const late = await writeVersionInto(folder, framed(2), new Map([...fresh]));
    expect(late).toEqual({ status: 'changed', file: 'images/late.png' });
    // A file added after the listing the plan was made from is not in the plan: it stays.
    const again = await snapshotPackFiles(folder);
    const written = await writeVersionInto(folder, framed(2), again, {
      hooks: {
        async at(point) {
          if (point === 'before:put:style.json') {
            await writeFile(path.join(folder, 'images', 'newest.png'), packPicture(6));
          }
        },
      },
    });
    expect(written).toEqual({ status: 'written' });
    expect(await names()).toContain('images/newest.png');
    expect(await names()).not.toContain('images/extra.png');
  });

  it('is not removed when the surplus file was saved to after the read', async () => {
    const { seen } = await laid();
    const saved = packPicture(30);
    const outcome = await writeVersionInto(folder, framed(2), seen, {
      hooks: {
        async at(point) {
          if (point === 'before:remove:images/old.png') {
            await writeFile(path.join(folder, 'images', 'old.png'), saved);
          }
        },
      },
    });
    expect(outcome).toEqual({ status: 'changed', file: 'images/old.png' });
    expect(await readFile(path.join(folder, 'images', 'old.png'))).toEqual(Buffer.from(saved));
  });

  it('replaces what the read saw even when that is in no version, since that was approved', async () => {
    await lay(framed(1));
    await writeFile(path.join(folder, 'style.json'), '{ not saved as a version yet');
    const seen = await snapshotPackFiles(folder);
    expect(await writeVersionInto(folder, framed(2), seen)).toEqual({ status: 'written' });
    expect(await text('style.json')).toBe(Buffer.from(framed(2).get('style.json')!).toString());
  });

  it('answers stopped, with nothing changed, when it is asked to stop before the first change', async () => {
    await lay(framed(1));
    const seen = await snapshotPackFiles(folder);
    const outcome = await writeVersionInto(folder, framed(2, 12), seen, { shouldStop: () => true });
    expect(outcome).toEqual({ status: 'stopped' });
    expect(await text('style.json')).toBe(Buffer.from(framed(1).get('style.json')!).toString());
  });

  it('follows a file the person renamed meanwhile: what is moved is not lost', async () => {
    const { seen } = await laid();
    const outcome = await writeVersionInto(folder, framed(2), seen, {
      hooks: {
        async at(point) {
          if (point === 'before:remove:images/old.png') {
            await rename(
              path.join(folder, 'images', 'old.png'),
              path.join(folder, 'images', 'kept.png'),
            );
          }
        },
      },
    });
    expect(outcome.status).toBe('written');
    expect(await names()).toContain('images/kept.png');
  });
});

describe('a write that fails half way', () => {
  it('keeps the pictures it put in a folder it made, once style.json names them', async () => {
    await lay(
      new Map<string, Uint8Array>([
        ['style.json', framed(1).get('style.json')!],
        ['fonts/old.ttf', Buffer.from('an old font')],
      ]),
    );
    const seen = await snapshotPackFiles(folder, false);
    const outcome = await writeVersionInto(folder, framed(2), seen, {
      caseInsensitive: false,
      hooks: {
        at: async (point) => {
          if (point === 'before:remove:fonts/old.ttf')
            await writeFile(path.join(folder, 'fonts', 'old.ttf'), 'saved meanwhile');
        },
      },
    });
    expect(outcome.status).toBe('changed');
    // The style is the version whole; only the surplus was left.
    expect((await names()).filter((name) => name !== 'fonts/old.ttf')).toEqual(
      [...framed(2).keys()].sort(),
    );
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'leaves the folder readable: the font its style.json names is not removed before it is written',
    async () => {
      const withFont = framed(1);
      await lay(withFont);
      const bare = framed(2);
      bare.delete('fonts/headline.woff2');
      const manifest = JSON.parse(Buffer.from(bare.get('style.json')!).toString()) as {
        fonts?: unknown;
        root: { type: string }[];
      };
      delete manifest.fonts;
      manifest.root = manifest.root.filter((node) => node.type === 'image');
      bare.set('style.json', Buffer.from(JSON.stringify(manifest, null, 2)));
      const seen = await snapshotPackFiles(folder);
      // The folder cannot take a new file at its top, so style.json cannot be replaced; the font could be removed.
      await chmod(folder, 0o555);
      try {
        await expect(writeVersionInto(folder, bare, seen)).rejects.toMatchObject({
          name: 'WriteProblem',
          file: 'style.json',
        });
      } finally {
        await chmod(folder, 0o755);
      }
      expect(await names()).toContain('fonts/headline.woff2');
      expect((await readStyleFolder(folder, false)).problems).toEqual([]);
    },
  );
});

describe('names that differ only in case', () => {
  it('renames the file to the version spelling, with its bytes, and does not remove it', async () => {
    await lay(framed(1));
    // The editor (or git on Windows) spells the extension in capitals.
    await rename(
      path.join(folder, 'images', 'frame.png'),
      path.join(folder, 'images', 'frame.PNG'),
    );
    const seen = await snapshotPackFiles(folder, true);
    expect([...seen.keys()]).toContain('images/frame.PNG');
    const outcome = await writeVersionInto(folder, framed(1), seen, { caseInsensitive: true });
    expect(outcome).toEqual({ status: 'written' });
    expect(await names()).toEqual(['fonts/headline.woff2', 'images/frame.png', 'style.json']);
    expect((await readStyleFolder(folder, false)).problems).toEqual([]);
  });

  it('leaves the other spelling alone where case matters, and writes the version file beside it', async ({
    skip,
  }) => {
    await lay(framed(1));
    // Both spellings can only stand side by side on a disk that tells them apart (not on Windows).
    if (await caseInsensitiveAt(folder)) skip();
    await rename(
      path.join(folder, 'images', 'frame.png'),
      path.join(folder, 'images', 'frame.PNG'),
    );
    const seen = await snapshotPackFiles(folder, false);
    // Where case matters the capitalised name is not a name a pack may hold: it is not seen, and stays.
    expect([...seen.keys()]).not.toContain('images/frame.PNG');
    const outcome = await writeVersionInto(folder, framed(1), seen, { caseInsensitive: false });
    expect(outcome).toEqual({ status: 'written' });
    expect(await names()).toEqual([
      'fonts/headline.woff2',
      'images/frame.PNG',
      'images/frame.png',
      'style.json',
    ]);
  });

  it('renames Style.json to style.json first, so that nothing is lost where they are one file', async () => {
    await lay(framed(1));
    await rename(path.join(folder, 'style.json'), path.join(folder, 'Style.json'));
    const seen = await snapshotPackFiles(folder, true);
    expect([...seen.keys()]).toContain('Style.json');
    expect(await writeVersionInto(folder, framed(2), seen, { caseInsensitive: true })).toEqual({
      status: 'written',
    });
    expect((await names()).filter((name) => name.toLowerCase() === 'style.json')).toEqual([
      'style.json',
    ]);
    expect(await text('style.json')).toBe(Buffer.from(framed(2).get('style.json')!).toString());
    expect((await stat(path.join(folder, 'style.json'))).isFile()).toBe(true);
  });
});
