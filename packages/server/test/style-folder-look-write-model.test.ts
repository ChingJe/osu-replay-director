/**
 * The model test of putting a look back: the real writer (`write-version.ts`) on a real look
 * folder, while an outside program (an editor, a script) changes the folder at every point the
 * writer lets it in, before and after each of its steps and just before each rename. Every seed
 * is one run; what is checked after it:
 *
 * - Nothing the outside program saved is lost: each content it saved is still in a file of the
 *   folder, unless the outside program itself overwrote or deleted it afterwards.
 * - A write that did not stop leaves the folder as the version when the outside program did
 *   nothing: every place and `layout.json` hold exactly the version's files, a place the version
 *   does not have is gone (folder and all) when nothing else was in it, and no temporary file
 *   is left.
 * - The files the writer is not about (the guide, the schemas, a file of the person's in a
 *   folder that is not a place) are as they were.
 * - Saving only `layout.json` changes no other file.
 * - A write that did not end with `written` (stopped, a change it found, a problem) leaves no
 *   place that breaks the look: a place of the version that holds a folder holds its `style.json`,
 *   unless the outside program itself made it so.
 * - Nothing behind a link that the outside program put where `styles` or `cards` was is changed
 *   or removed, and a link there is a problem, not something the writer goes through.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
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
beforeEach(async () => {
  root = await makeTempRoot();
});
afterEach(() => removeTempRoot(root));

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const PLACES = ['styles/combo', 'styles/pp', 'cards/results', 'thumbnail'];

interface Options {
  n: number;
  side: number;
  font: boolean;
}

/** The files of one place of a version: its `style.json` names the frame, and optionally the font. */
function style(options: Options): Map<string, Uint8Array> {
  const { manifest, files } = framedPack();
  const spec = manifest as unknown as {
    version: string;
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
  map.set('style.json', Buffer.from(JSON.stringify(manifest, null, 2)));
  return map;
}

/** A version of a look: a style in each of `places`, and a `layout.json` that names them. */
function look(n: number, places: readonly string[]): LookFiles {
  return {
    places: new Map(
      places.map((place, index) => [
        place,
        style({ n: n * 10 + index, side: 8 + ((n + index) % 3) * 2, font: (n + index) % 2 === 0 }),
      ]),
    ),
    layout: Buffer.from(JSON.stringify({ n, places })),
  };
}

/** All files below `folder`, by name, with their hashes (a link to a folder is looked into). */
async function everything(folder: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const visit = async (directory: string, prefix: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const isFolder =
        entry.isDirectory() ||
        (entry.isSymbolicLink() &&
          (await stat(path.join(directory, entry.name)).then((info) => info.isDirectory())));
      if (isFolder) await visit(path.join(directory, entry.name), `${prefix}${entry.name}/`);
      else
        found.set(`${prefix}${entry.name}`, sha(await readFile(path.join(directory, entry.name))));
    }
  };
  await visit(folder, '');
  return found;
}

/** `files` without the temporary files a write may be making. */
const untemp = (files: Map<string, string>): Map<string, string> =>
  new Map([...files].filter(([name]) => !name.endsWith('.tmp')));

/** The folders below `folder`, by name. */
async function folders(folder: string): Promise<string[]> {
  const found: string[] = [];
  const visit = async (directory: string, prefix: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      found.push(`${prefix}${entry.name}`);
      await visit(path.join(directory, entry.name), `${prefix}${entry.name}/`);
    }
  };
  await visit(folder, '');
  return found;
}

/** What the files of `look` are called from the root of the folder. */
function namesOf(version: LookFiles): Map<string, Uint8Array> {
  const named = new Map<string, Uint8Array>();
  for (const [place, files] of version.places) {
    for (const [name, data] of files) named.set(`${place}/${name}`, data);
  }
  named.set('layout.json', version.layout);
  return named;
}

async function put(folder: string, files: ReadonlyMap<string, Uint8Array>): Promise<void> {
  for (const [name, data] of files) {
    await mkdir(path.dirname(path.join(folder, ...name.split('/'))), { recursive: true });
    await writeFile(path.join(folder, ...name.split('/')), data);
  }
}

async function run(seed: number, only: boolean): Promise<void> {
  const rng = random(seed);
  const pick = (count: number): number => Math.floor(rng() * count);
  const folder = path.join(root, `run-${seed}-${only ? 'layout' : 'look'}`);
  // The folder holds one version; the writer is asked for another, with some places the folder
  // has not, and the folder has some places the other lacks.
  const heldPlaces = PLACES.filter(() => pick(2) === 0)
    .concat(PLACES[0]!)
    .slice(0, 3);
  const wantedPlaces = PLACES.filter(() => pick(2) === 0).concat(PLACES[1]!);
  const held = look(1, [...new Set(heldPlaces)]);
  const target = look(2, [...new Set(wantedPlaces)]);
  const replacing = pick(3) === 0;
  const heldFiles = namesOf(held);
  if (replacing)
    heldFiles.set('layout.json', Buffer.from(JSON.stringify({ not: 'a version', seed })));
  await put(folder, heldFiles);
  const keepers = new Map<string, Uint8Array>([
    ['GUIDE.md', Buffer.from('the guide')],
    ['schema/style.schema.json', Buffer.from('{}')],
    ['notes/todo.txt', Buffer.from('mine')],
  ]);
  await put(folder, keepers);
  const seen = await snapshotLookFiles(folder, false);

  const saved = new Set<string>();
  let counter = 0;
  let touched = false;
  /** The names the outside program deleted, moved away or put behind a link. */
  const taken = new Set<string>();
  /** The outside program itself left a place without its `style.json`. */
  let brokeItself = false;
  /** What the folder a link was put in front of held when that was done. */
  let behind: { folder: string; files: Map<string, string> } | null = null;
  const outside = async (): Promise<void> => {
    // After a link stands where `styles` or `cards` was, the outside program leaves the files alone.
    if (behind !== null) return;
    const names = [...(await everything(folder)).keys()].filter(
      (name) => !keepers.has(name) && !name.endsWith('.tmp'),
    );
    const name = names[pick(names.length)];
    const unique = `${seed}-${counter++}`;
    const file = (n: string): string => path.join(folder, ...n.split('/'));
    switch (pick(8)) {
      case 0: {
        // Saves a file again with new content.
        if (name === undefined || name.startsWith('fonts/') || name.includes('/fonts/')) return;
        const content =
          name === 'layout.json'
            ? Buffer.from(JSON.stringify({ edited: unique }))
            : name.endsWith('style.json')
              ? Buffer.from(
                  JSON.stringify({
                    ...(JSON.parse(await readFile(file(name), 'utf-8')) as object),
                    version: `9.0.${counter}`,
                  }),
                )
              : Buffer.concat([Buffer.from(packPicture(8)), Buffer.from(unique)]);
        const before = sha(await readFile(file(name)).catch(() => Buffer.alloc(0)));
        saved.delete(before);
        await writeFile(file(name), content);
        saved.add(sha(content));
        break;
      }
      case 1: {
        // Adds a picture to a place.
        const place = PLACES[pick(PLACES.length)]!;
        const content = Buffer.concat([Buffer.from(packPicture(8)), Buffer.from(unique)]);
        // A file of its own in a place the write makes is the person's: the place stays with it.
        if (
          !held.places.has(place) ||
          (await stat(file(`${place}/style.json`)).catch(() => null)) === null
        )
          brokeItself = true;
        await mkdir(path.join(folder, ...place.split('/'), 'images'), { recursive: true });
        await writeFile(file(`${place}/images/added-${counter}.png`), content);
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
        taken.add(name);
        if (name.endsWith('style.json')) brokeItself = true;
        break;
      }
      case 3: {
        // Renames a picture.
        if (name === undefined || !name.includes('/images/')) return;
        taken.add(name);
        await rename(file(name), path.join(path.dirname(file(name)), `moved-${counter}.png`)).catch(
          () => {},
        );
        break;
      }
      case 4: {
        // Makes a place of its own that the version does not have.
        const place = PLACES[pick(PLACES.length)]!;
        const content = Buffer.from(JSON.stringify({ made: unique }));
        await mkdir(path.join(folder, ...place.split('/')), { recursive: true });
        const existing = await readFile(file(`${place}/style.json`)).catch(() => null);
        if (existing !== null) saved.delete(sha(existing));
        await writeFile(file(`${place}/style.json`), content);
        saved.add(sha(content));
        break;
      }
      case 5: {
        // Puts a link where `styles` or `cards` was: the folder moves elsewhere and a link to it stands in its place.
        const parent = pick(2) === 0 ? 'styles' : 'cards';
        const elsewhere = path.join(root, `elsewhere-${seed}-${only ? 'layout' : 'look'}`);
        const real = path.join(elsewhere, parent);
        if ((await stat(file(parent)).catch(() => null)) === null) return;
        await mkdir(elsewhere, { recursive: true });
        await rename(file(parent), real);
        await symlink(real, file(parent), 'dir');
        for (const n of names) if (n.startsWith(`${parent}/`)) taken.add(n);
        // What the writer put in a place it made before that is behind the link now: not its to take away.
        brokeItself = true;
        behind = { folder: elsewhere, files: untemp(await everything(elsewhere)) };
        break;
      }
      default:
        return;
    }
    touched = true;
  };

  const chance = pick(4) === 0 ? 0 : 0.3 + rng() * 0.4;
  const stop = pick(6) === 0;
  const hooks = {
    async at() {
      if (rng() < chance) await outside();
    },
  };
  let outcome: { status: 'written' | 'stopped' | 'changed' | 'problem' };
  try {
    outcome = only
      ? await writeLayoutInto(folder, target.layout, seen, {
          caseInsensitive: false,
          shouldStop: () => stop,
          hooks,
        })
      : await writeLookInto(folder, target, seen, {
          caseInsensitive: false,
          shouldStop: () => stop,
          hooks,
        });
  } catch (error) {
    if (!(error instanceof WriteProblem)) throw error;
    outcome = { status: 'problem' };
  }

  const after = await everything(folder);
  // Nothing the outside program saved is lost.
  const present = new Set(after.values());
  for (const hash of saved) expect(present.has(hash), `seed ${seed}: a save was lost`).toBe(true);
  // The files the writer is not about are as they were.
  for (const [name, data] of keepers)
    expect(after.get(name), `seed ${seed}: ${name}`).toBe(sha(data));
  expect([...after.keys()].filter((name) => name.endsWith('.tmp'))).toEqual([]);
  if (!touched && outcome.status === 'written') {
    if (only) {
      // Only layout.json changed.
      for (const [name, data] of heldFiles) {
        if (name === 'layout.json') continue;
        expect(after.get(name), `seed ${seed}: ${name}`).toBe(sha(data));
      }
      expect(after.get('layout.json')).toBe(sha(target.layout));
    } else {
      const wanted = namesOf(target);
      const names = [...after.keys()].filter((name) => !keepers.has(name)).sort();
      expect(names).toEqual([...wanted.keys()].sort());
      for (const [name, data] of wanted)
        expect(after.get(name), `seed ${seed}: ${name}`).toBe(sha(data));
      // A place the version does not have is gone, its folders with it.
      const dirs = await folders(folder);
      for (const place of PLACES.filter((entry) => !target.places.has(entry))) {
        expect(dirs, `seed ${seed}: ${place}`).not.toContain(place);
      }
    }
  }
  // A write that did not end leaves no place of the version without its style.json.
  if (outcome.status !== 'written' && !brokeItself) {
    for (const place of target.places.keys()) {
      const dir = path.join(folder, ...place.split('/'));
      if ((await stat(dir).catch(() => null)) === null) continue;
      expect(
        await stat(path.join(dir, 'style.json')).catch(() => null),
        `seed ${seed}: ${place} was left without its style.json after ${outcome.status}`,
      ).not.toBeNull();
    }
  }
  // What stands of the version names nothing that is missing: the files of a style.json that was
  // put are there, and so are the styles of a layout.json that was put.
  if (behind === null && !only) {
    const layoutStands = after.get('layout.json') === sha(target.layout);
    for (const [place, files] of target.places) {
      const stands = after.get(`${place}/style.json`) === sha(files.get('style.json')!);
      if (layoutStands && !taken.has(`${place}/style.json`))
        expect(
          after.has(`${place}/style.json`),
          `seed ${seed}: ${place} is gone, and layout.json names it (${outcome.status})`,
        ).toBe(true);
      if (!stands) continue;
      for (const name of files.keys()) {
        if (taken.has(`${place}/${name}`)) continue;
        expect(
          after.has(`${place}/${name}`),
          `seed ${seed}: ${place}/${name} is gone, and style.json names it (${outcome.status})`,
        ).toBe(true);
      }
    }
  }
  // Nothing behind a link was changed.
  const link = behind as { folder: string; files: Map<string, string> } | null;
  if (link !== null) {
    expect([...untemp(await everything(link.folder))], `seed ${seed}: behind the link`).toEqual([
      ...link.files,
    ]);
  }
  if (!touched && outcome.status === 'stopped') {
    for (const [name, data] of heldFiles) expect(after.get(name)).toBe(sha(data));
  }
}

describe('putting a look back while an outside program saves', () => {
  for (let seed = 1; seed <= 300; seed++) {
    it(`loses no save and leaves the look as the version (seed ${seed})`, () => run(seed, false));
  }
});

describe('saving only the layout of a look while an outside program saves', () => {
  for (let seed = 1; seed <= 150; seed++) {
    it(`loses no save and touches no other file (seed ${seed})`, () => run(seed, true));
  }
});
