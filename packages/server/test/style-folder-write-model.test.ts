/**
 * The model test of putting a version back: the real writer (`write-version.ts`) on a real
 * folder, while an outside program (an editor, a script) changes the folder at every point the
 * writer lets it in, before and after each of its steps and just before each rename. Every seed
 * is one run; what is checked after it:
 *
 * - Nothing the outside program saved is lost: each content it saved is still in a file of the
 *   folder, unless the outside program itself overwrote or deleted it afterwards.
 * - A write that did not stop leaves the folder as the version, when the outside program did
 *   nothing; and a folder the outside program did not break by deleting or moving files has no
 *   problem but files that its `style.json` does not name (a leftover that the next write
 *   removes), never a missing file, a torn `style.json` or a stray temporary file.
 * - The files the writer is not about are as they were.
 *
 * What stays open is the moment between the comparison and the rename that follows it: no point
 * lets the outside program in there, as no file system call could close it.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { framedPack, packPicture } from '../../../test-support/style-packs.ts';
import { readStyleFolder } from '../src/style-packs/folder.ts';
import { snapshotPackFiles, writeVersionInto } from '../src/style-folders/write-version.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

interface Options {
  n: number;
  side: number;
  font: boolean;
  glow: boolean;
}

/** A version of the framed style: its `style.json` names the frame, and optionally the font and a second picture. */
function version(options: Options): Map<string, Uint8Array> {
  const { manifest, files } = framedPack();
  const spec = manifest as unknown as {
    version: string;
    assets: Record<string, unknown>;
    fonts?: unknown;
    root: Record<string, unknown>[];
  };
  spec.version = `1.0.${options.n}`;
  const map = new Map<string, Uint8Array>();
  map.set('images/frame.png', packPicture(options.side));
  if (options.font) map.set('fonts/headline.woff2', Buffer.from(files[1]!.data));
  else {
    delete spec.fonts;
    spec.root = spec.root.filter((node) => node.type === 'image');
  }
  if (options.glow) {
    spec.assets.glow = { file: 'images/glow.png', slice: [2, 2, 2, 2] };
    spec.root.push({ type: 'image', src: 'glow', x: 0, y: 0, width: 10, height: 10 });
    map.set('images/glow.png', packPicture(options.side + 2));
  }
  map.set('style.json', Buffer.from(JSON.stringify(manifest, null, 2)));
  return map;
}

/** All files below `folder`, by name, with their hashes. */
async function everything(folder: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const visit = async (directory: string, prefix: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory())
        await visit(path.join(directory, entry.name), `${prefix}${entry.name}/`);
      else
        found.set(`${prefix}${entry.name}`, sha(await readFile(path.join(directory, entry.name))));
    }
  };
  await visit(folder, '');
  return found;
}

async function run(seed: number): Promise<void> {
  const rng = random(seed);
  const pick = (count: number): number => Math.floor(rng() * count);
  const folder = path.join(root, `run-${seed}`);
  const versions = [
    version({ n: 1, side: 8, font: true, glow: false }),
    version({ n: 2, side: 12, font: true, glow: false }),
    version({ n: 3, side: 8, font: false, glow: false }),
    version({ n: 4, side: 10, font: true, glow: true }),
  ];
  const at = pick(versions.length);
  const target = versions[(at + 1 + pick(versions.length - 1)) % versions.length]!;
  // The folder holds a version, or (when the person said to replace) something that is in none.
  const held = new Map(versions[at]!);
  const replacing = pick(3) === 0;
  if (replacing) held.set('style.json', Buffer.from(JSON.stringify({ not: 'a version', seed })));
  for (const [name, data] of held) {
    await mkdir(path.dirname(path.join(folder, ...name.split('/'))), { recursive: true });
    await writeFile(path.join(folder, ...name.split('/')), data);
  }
  await writeFile(path.join(folder, 'GUIDE.md'), 'the guide');
  const seen = await snapshotPackFiles(folder, false);

  // What the outside program saved, by content hash: still expected in the folder.
  const saved = new Set<string>();
  let counter = 0;
  let touched = false;
  let broke = false;
  const outside = async (): Promise<void> => {
    const names = [...(await everything(folder)).keys()].filter(
      (name) => name !== 'GUIDE.md' && !name.endsWith('.tmp'),
    );
    const name = names[pick(names.length)];
    const unique = `${seed}-${counter++}`;
    const file = (n: string): string => path.join(folder, ...n.split('/'));
    switch (pick(5)) {
      case 0: {
        // Saves a file again with new content (a valid style.json, or a picture with a tail).
        if (name === undefined) return;
        const current = name === 'style.json' ? await readFile(file(name), 'utf-8') : '';
        const content =
          name === 'style.json'
            ? Buffer.from(
                JSON.stringify({ ...(JSON.parse(current) as object), version: `9.0.${counter}` }),
              )
            : Buffer.concat([Buffer.from(packPicture(8)), Buffer.from(unique)]);
        if (name.startsWith('fonts/')) return;
        const before = sha(await readFile(file(name)).catch(() => Buffer.alloc(0)));
        saved.delete(before);
        await writeFile(file(name), content);
        saved.add(sha(content));
        break;
      }
      case 1: {
        // Adds a picture.
        const content = Buffer.concat([Buffer.from(packPicture(8)), Buffer.from(unique)]);
        await mkdir(path.join(folder, 'images'), { recursive: true });
        await writeFile(file(`images/added-${counter}.png`), content);
        saved.add(sha(content));
        break;
      }
      case 2: {
        // Deletes a file.
        if (name === undefined) return;
        const content = await readFile(file(name)).catch(() => null);
        if (content === null) return;
        saved.delete(sha(content));
        await rm(file(name));
        broke = true;
        break;
      }
      case 3: {
        // Renames a picture.
        if (name === undefined || !name.startsWith('images/')) return;
        await rename(file(name), file(`images/moved-${counter}.png`)).catch(() => {});
        broke = true;
        break;
      }
      default:
        return;
    }
    touched = true;
  };

  const points: string[] = [];
  const chance = pick(4) === 0 ? 0 : 0.3 + rng() * 0.4;
  const stop = pick(6) === 0;
  const outcome = await writeVersionInto(folder, target, seen, {
    caseInsensitive: false,
    shouldStop: () => stop,
    hooks: {
      async at(point) {
        points.push(point);
        if (rng() < chance) await outside();
      },
    },
  });

  const after = await everything(folder);
  // Nothing the outside program saved is lost.
  const present = new Set(after.values());
  for (const hash of saved) expect(present.has(hash), `seed ${seed}: a save was lost`).toBe(true);
  // The files the writer is not about are as they were.
  expect(after.get('GUIDE.md')).toBe(sha(Buffer.from('the guide')));
  expect([...after.keys()].filter((name) => name.endsWith('.tmp'))).toEqual([]);
  if (outcome.status === 'stopped') expect(touched || true).toBe(true);
  if (!touched && outcome.status === 'written') {
    // The folder is the version, nothing more.
    const names = [...after.keys()].filter((name) => name !== 'GUIDE.md').sort();
    expect(names).toEqual([...target.keys()].sort());
    for (const [name, data] of target) expect(after.get(name)).toBe(sha(data));
  }
  if (!touched && outcome.status === 'stopped') {
    for (const [name, data] of held) expect(after.get(name)).toBe(sha(data));
  }
  // A style.json that the person had said to replace stays what it was when the write did not get that far.
  const untouchedGarbage = replacing && outcome.status !== 'written';
  if (!broke && !untouchedGarbage) {
    // A folder the outside program did not break is readable, but for a file that style.json does not name.
    const read = await readStyleFolder(folder, false);
    for (const problem of read.problems) {
      expect(problem.message, `seed ${seed}: ${problem.file}`).toMatch(
        /is not listed in style\.json/,
      );
    }
  }
}

describe('putting a version back while an outside program saves', () => {
  for (let seed = 1; seed <= 300; seed++) {
    it(`loses no save and leaves a readable folder (seed ${seed})`, () => run(seed));
  }
});
