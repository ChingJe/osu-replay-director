/**
 * Putting a whole look back into its folder, case by case: the order of the writes, what is
 * compared before the first change, what an unfinished write leaves behind, and what is never
 * done behind a link or a file where a folder has to be. The random runs of the same writer are
 * in the model test of the look.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { framedPack, packPicture } from '../../../test-support/style-packs.ts';
import {
  WriteProblem,
  snapshotLookFiles,
  writeLayoutInto,
  writeLookInto,
} from '../src/style-folders/write-version.ts';
import type { LookFiles } from '../src/style-folders/write-version.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let folder: string;
beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'mine');
});
afterEach(() => removeTempRoot(root));

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const exists = (file: string): Promise<boolean> =>
  stat(file).then(
    () => true,
    () => false,
  );
const at = (name: string): string => path.join(folder, ...name.split('/'));

/** The files of one place: a picture, and a `style.json` of the version `1.0.<n>`. */
function style(n: number): Map<string, Uint8Array> {
  const { manifest, files } = framedPack();
  const spec = manifest as unknown as {
    version: string;
    fonts?: unknown;
    root: { type: string }[];
  };
  spec.version = `1.0.${n}`;
  delete spec.fonts;
  spec.root = spec.root.filter((node) => node.type === 'image');
  void files;
  return new Map<string, Uint8Array>([
    ['images/frame.png', packPicture(8 + (n % 3))],
    ['style.json', Buffer.from(JSON.stringify(manifest, null, 2))],
  ]);
}

/** A look: a style of version `n` in each of `places`, and a `layout.json` that is only a text. */
function look(
  n: number,
  places: readonly string[],
  layout = `layout ${n}`,
): { places: Map<string, Map<string, Uint8Array>>; layout: Buffer } {
  return {
    places: new Map(places.map((place) => [place, style(n)])),
    layout: Buffer.from(layout),
  };
}

async function lay(version: LookFiles): Promise<void> {
  for (const [place, files] of version.places) {
    for (const [name, data] of files) {
      await mkdir(path.dirname(at(`${place}/${name}`)), { recursive: true });
      await writeFile(at(`${place}/${name}`), data);
    }
  }
  await writeFile(at('layout.json'), version.layout);
}

/** All files below `directory` by name with their hashes, a link to a folder looked into. */
async function everything(directory = folder): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const visit = async (dir: string, prefix: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const isFolder =
        entry.isDirectory() || (entry.isSymbolicLink() && (await stat(full)).isDirectory());
      if (isFolder) await visit(full, `${prefix}${entry.name}/`);
      else found.set(`${prefix}${entry.name}`, sha(await readFile(full)));
    }
  };
  await visit(directory, '');
  return found;
}

const SEEN_OPTIONS = { caseInsensitive: false } as const;

async function write(
  version: LookFiles,
  hooks?: (point: string) => Promise<void> | void,
): ReturnType<typeof writeLookInto> {
  const seen = await snapshotLookFiles(folder, false);
  return writeLookInto(folder, version, seen, {
    ...SEEN_OPTIONS,
    ...(hooks === undefined ? {} : { hooks: { at: hooks } }),
  });
}

describe('the order of the writes of a look', () => {
  it('puts layout.json after every style.json and before anything is removed', async () => {
    const held = look(1, ['styles/combo', 'styles/pp']);
    held.places.get('styles/combo')!.set('images/old.png', packPicture(8));
    await lay(held);
    const points: string[] = [];
    const outcome = await write(look(2, ['styles/combo']), (point) => {
      points.push(point);
    });
    expect(outcome).toEqual({ status: 'written' });
    const puts = points.filter((point) => point.startsWith('before:put:'));
    const removes = points.filter((point) => point.startsWith('before:remove:'));
    expect(removes.length).toBeGreaterThan(1);
    const layoutAt = points.indexOf('before:put:layout.json');
    expect(layoutAt).toBeGreaterThan(points.lastIndexOf('before:put:styles/combo/style.json'));
    expect(layoutAt).toBeLessThan(points.indexOf(removes[0]!));
    expect(puts[puts.length - 1]).toBe('before:put:layout.json');
    // The surplus of a place that stays and the files of a place that goes are removed.
    expect(await exists(at('styles/combo/images/old.png'))).toBe(false);
    expect(await exists(at('styles/pp'))).toBe(false);
  });
});

describe('what is compared before the first change', () => {
  it('leaves everything as it is when a surplus file was saved after the read', async () => {
    const held = look(1, ['styles/combo', 'styles/pp']);
    held.places.get('styles/pp')!.set('images/old.png', packPicture(8));
    await lay(held);
    const outcome = await write(look(2, ['styles/combo']), async (point) => {
      if (point === 'start')
        await writeFile(at('styles/pp/images/old.png'), 'saved after the read');
    });
    expect(outcome).toEqual({ status: 'changed', file: 'styles/pp/images/old.png' });
    const expected = await (async () => {
      const copy = new Map(await everything());
      return copy;
    })();
    // Not one other file was touched: the styles and layout.json still hold the held version.
    for (const [place, files] of held.places) {
      for (const [name, data] of files) {
        if (name === 'images/old.png') continue;
        expect(expected.get(`${place}/${name}`)).toBe(sha(data));
      }
    }
    expect(expected.get('layout.json')).toBe(sha(held.layout));
  });

  it('removes nothing of a dropped place when layout.json was saved to after the read', async () => {
    await lay(look(1, ['styles/combo', 'styles/pp']));
    const outcome = await write(look(2, ['styles/combo']), async (point) => {
      // The person uses the place again, in the layout.json they save while the write goes on.
      if (point === 'after:put:layout.json')
        await writeFile(at('layout.json'), 'uses styles/pp again');
    });
    expect(outcome.status).toBe('changed');
    expect(await exists(at('styles/pp/style.json'))).toBe(true);
    expect(await exists(at('styles/pp/images/frame.png'))).toBe(true);
    expect(await readFile(at('layout.json'), 'utf-8')).toBe('uses styles/pp again');
  });

  it('writes layout.json alone and leaves every place, even when they differ', async () => {
    const held = look(1, ['styles/combo', 'styles/pp']);
    await lay(held);
    const before = await everything();
    const seen = await snapshotLookFiles(folder, false);
    const outcome = await writeLayoutInto(
      folder,
      Buffer.from('another layout'),
      seen,
      SEEN_OPTIONS,
    );
    expect(outcome).toEqual({ status: 'written' });
    const after = await everything();
    expect(
      [...after].filter(([name, hash]) => before.get(name) !== hash).map(([name]) => name),
    ).toEqual(['layout.json']);
  });
});

describe('a write that does not end', () => {
  it('makes no folder before everything was compared', async () => {
    await lay(look(1, ['styles/combo']));
    let seenAtStart: boolean | null = null;
    const outcome = await write(
      look(2, ['styles/combo', 'cards/results', 'thumbnail']),
      async (point) => {
        if (point === 'start') {
          seenAtStart = (await exists(at('cards'))) || (await exists(at('thumbnail')));
          // The person saves layout.json again before the first change.
          await writeFile(at('layout.json'), 'saved again');
        }
      },
    );
    expect(outcome).toEqual({ status: 'changed', file: 'layout.json' });
    expect(seenAtStart).toBe(false);
    expect(await exists(at('cards'))).toBe(false);
    expect(await exists(at('thumbnail'))).toBe(false);
  });

  it('takes away the places it made, with the folders above them, when it ends as changed', async () => {
    await lay(look(1, ['styles/combo']));
    const before = await everything();
    const outcome = await write(
      look(2, ['styles/combo', 'cards/results', 'thumbnail']),
      async (point) => {
        if (point === 'after:put:thumbnail/style.json') {
          await writeFile(at('layout.json'), 'saved again');
        }
      },
    );
    expect(outcome.status).toBe('changed');
    expect(await exists(at('cards'))).toBe(false);
    expect(await exists(at('thumbnail'))).toBe(false);
    // A place that was there stays as the write left it, as a write of one style leaves its folder.
    expect(await exists(at('styles/combo/style.json'))).toBe(true);
    expect(await readFile(at('layout.json'), 'utf-8')).toBe('saved again');
    expect(before.has('styles/combo/style.json')).toBe(true);
  });

  it('takes the places it made away when a step fails, and keeps what the person added to one', async () => {
    await lay(look(1, ['styles/combo']));
    await expect(
      write(look(2, ['styles/combo', 'cards/results', 'thumbnail']), async (point) => {
        if (point === 'after:put:cards/results/style.json') {
          await writeFile(at('thumbnail/images/mine.png'), 'the person saved it here');
        }
        if (point === 'before:put:layout.json') throw new Error('the editor crashed');
      }),
    ).rejects.toThrow('the editor crashed');
    expect(await exists(at('cards'))).toBe(false);
    // The place that holds a file of the person's stays, with that file and not the writer's own.
    expect(await readFile(at('thumbnail/images/mine.png'), 'utf-8')).toBe(
      'the person saved it here',
    );
    expect(await exists(at('thumbnail/style.json'))).toBe(false);
    expect(await exists(at('thumbnail/images/frame.png'))).toBe(false);
  });

  it('keeps the places it made once layout.json names them, when only the surplus is left', async () => {
    const held = look(1, ['styles/combo']);
    held.places.get('styles/combo')!.set('images/old.png', packPicture(8));
    await lay(held);
    const version = look(2, ['styles/combo', 'cards/results', 'thumbnail']);
    const outcome = await write(version, async (point) => {
      if (point === 'before:remove:styles/combo/images/old.png')
        await writeFile(at('styles/combo/images/old.png'), 'saved meanwhile');
    });
    expect(outcome.status).toBe('changed');
    for (const [place, files] of version.places)
      for (const name of files.keys()) expect(await exists(at(`${place}/${name}`))).toBe(true);
  });

  it('keeps the pictures it put in a place that was there, once its style.json names them', async () => {
    const held = look(1, ['styles/combo']);
    held.places.get('styles/combo')!.delete('images/frame.png');
    await lay(held);
    const outcome = await write(look(2, ['styles/combo', 'thumbnail']), async (point) => {
      if (point === 'before:put:layout.json') await writeFile(at('layout.json'), 'saved again');
    });
    expect(outcome.status).toBe('changed');
    expect(await readFile(at('styles/combo/style.json'), 'utf-8')).toContain('1.0.2');
    expect(await exists(at('styles/combo/images/frame.png'))).toBe(true);
    expect(await exists(at('thumbnail'))).toBe(false);
  });

  it('does not take away a file of its own that the person saved to since', async () => {
    await lay(look(1, ['styles/combo']));
    await write(look(2, ['styles/combo', 'cards/results']), async (point) => {
      if (point === 'after:put:cards/results/images/frame.png') {
        await writeFile(at('cards/results/images/frame.png'), 'the person saved this');
      }
      if (point === 'before:put:layout.json') await writeFile(at('layout.json'), 'saved again');
    });
    expect(await readFile(at('cards/results/images/frame.png'), 'utf-8')).toBe(
      'the person saved this',
    );
  });
});

describe('a link or a file where a folder has to be', () => {
  /** Another folder that holds `styles` of one place, and what it holds. */
  async function elsewhere(): Promise<{ folder: string; before: Map<string, string> }> {
    const outside = path.join(root, 'elsewhere');
    for (const [name, data] of style(5)) {
      await mkdir(path.dirname(path.join(outside, 'combo', name)), { recursive: true });
      await writeFile(path.join(outside, 'combo', name), data);
    }
    return { folder: outside, before: await everything(outside) };
  }

  it('is a problem when styles is a link, and nothing behind it is written or removed', async () => {
    await lay(look(1, ['cards/results']));
    const outside = await elsewhere();
    await symlink(outside.folder, at('styles'), 'dir');
    const seen = await snapshotLookFiles(folder, false);
    // What stands behind the link is not what the folder holds.
    expect([...seen.keys()].filter((name) => name.startsWith('styles/'))).toEqual([]);
    for (const version of [look(2, ['styles/combo']), look(2, ['cards/results'])]) {
      await expect(writeLookInto(folder, version, seen, SEEN_OPTIONS)).rejects.toEqual(
        expect.objectContaining({
          message: 'styles: is not a plain folder (a link or a file is there)',
        }),
      );
    }
    expect(await everything(outside.folder)).toEqual(outside.before);
  });

  it('is a problem when a place the version does not have is a link', async () => {
    await lay(look(1, ['styles/combo']));
    const outside = await elsewhere();
    await symlink(path.join(outside.folder, 'combo'), at('styles/pp'), 'dir');
    const seen = await snapshotLookFiles(folder, false);
    expect([...seen.keys()].filter((name) => name.startsWith('styles/pp'))).toEqual([]);
    await expect(
      writeLookInto(folder, look(2, ['styles/combo']), seen, SEEN_OPTIONS),
    ).rejects.toEqual(
      expect.objectContaining({
        message: 'styles/pp: is not a plain folder (a link or a file is there)',
      }),
    );
    expect(await everything(outside.folder)).toEqual(outside.before);
    expect(await readFile(at('layout.json'), 'utf-8')).toBe('layout 1');
  });

  it('is a problem when cards is a file, and when a place of the version is a link', async () => {
    await lay(look(1, ['styles/combo']));
    await writeFile(at('cards'), 'a file');
    const seen = await snapshotLookFiles(folder, false);
    const problem = (error: unknown): string => (error as WriteProblem).message;
    const first = await writeLookInto(
      folder,
      look(2, ['styles/combo', 'cards/results']),
      seen,
      SEEN_OPTIONS,
    ).catch(problem);
    expect(first).toBe('cards: is not a plain folder (a link or a file is there)');
    const outside = await elsewhere();
    await symlink(path.join(outside.folder, 'combo'), at('thumbnail'), 'dir');
    const second = await writeLookInto(
      folder,
      look(2, ['styles/combo', 'thumbnail']),
      seen,
      SEEN_OPTIONS,
    ).catch(problem);
    expect(second).toBe('thumbnail: is not a plain folder (a link or a file is there)');
    expect(await everything(outside.folder)).toEqual(outside.before);
  });

  it('is a problem when the link appears after the folder was planned, before the step that changes', async () => {
    await lay(look(1, ['styles/combo', 'cards/results']));
    const outside = await elsewhere();
    const real = path.join(root, 'moved-styles');
    const seen = await snapshotLookFiles(folder, false);
    let error: unknown = null;
    try {
      await writeLookInto(folder, look(2, ['styles/combo', 'cards/results']), seen, {
        ...SEEN_OPTIONS,
        hooks: {
          async at(point) {
            if (point === 'before:put:styles/combo/images/frame.png') {
              const { rename } = await import('node:fs/promises');
              await rename(at('styles'), real);
              await symlink(real, at('styles'), 'dir');
            }
          },
        },
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(WriteProblem);
    expect((error as WriteProblem).message).toBe(
      'styles: is not a plain folder (a link or a file is there)',
    );
    // What the version would have changed behind the link is as it was.
    expect(await readFile(path.join(real, 'combo', 'style.json'), 'utf-8')).toBe(
      Buffer.from(style(1).get('style.json')!).toString(),
    );
    expect(await everything(outside.folder)).toEqual(outside.before);
  });

  it('writes layout.json alone through a link at styles, which it does not touch', async () => {
    await lay(look(1, ['cards/results']));
    const outside = await elsewhere();
    await symlink(outside.folder, at('styles'), 'dir');
    const seen = await snapshotLookFiles(folder, false);
    const outcome = await writeLayoutInto(folder, Buffer.from('only this'), seen, SEEN_OPTIONS);
    expect(outcome).toEqual({ status: 'written' });
    expect(await readFile(at('layout.json'), 'utf-8')).toBe('only this');
    expect(await everything(outside.folder)).toEqual(outside.before);
  });
});
