import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const FOLDER = path.join(import.meta.dirname, '..', 'src', 'library');
const REMOVES = /\b(?:rm|rmdir|unlink)(?:Sync)?\b/;
const OVERWRITES =
  /(?<![.#\w])(?:rename|copyFile|writeFile|appendFile|writeFileAtomic|cp|truncate|open)(?:Sync)?\(/;

/** Every line that removes something, by file. What is not `removeTwin`'s is no file of the user. */
const REMOVALS: Record<string, string[]> = {
  'remove-twin.ts': ['await unlink(files[0]);', 'await rmdir(folder);'],
  // `library-move.json`, the record of the move.
  'move-record.ts': ['if (nothing) return rm(this.#file, { force: true });'],
  // The file made to see whether a folder can be written.
  'move-fs.ts': ['await unlink(probe).catch(() => {});'],
  // The empty folders a library makes when it opens; a folder with anything in it stays.
  'library-setting.ts': [
    'for (const name of await readdir(dir)) await rmdir(path.join(dir, name));',
    'await rmdir(dir);',
  ],
};

/** Every line that could write over something. A folder is renamed over an empty one at most. */
const WRITES: Record<string, string[]> = {
  // Never over a file: see the test of `COPYFILE_EXCL`.
  'copy-made.ts': [
    'await copyFile(path.join(from, name), file, constants.COPYFILE_EXCL).catch((error: unknown) => {',
  ],
  'library-location.ts': [
    'await rename(aside, from);',
    'await retryWhileLocked(() => rename(from, aside), { delaysMs: RENAME_RETRY_DELAYS_MS });',
  ],
  'old-library.ts': [
    'await retryWhileLocked(() => rename(aside, before), { delaysMs: RENAME_RETRY_DELAYS_MS });',
  ],
  'library-setting.ts': [
    // `app-settings.json`.
    'await writeFileAtomic(file, JSON.stringify(json, null, 2));',
    'await retryWhileLocked(() => rename(candidates[0]!, folder), {',
  ],
  // `library-move.json`.
  'move-record.ts': ['await writeFileAtomic(this.#file, textOf(next));'],
  // The file made to see whether a folder can be written.
  'move-fs.ts': ["await writeFile(probe, '');"],
  // The sample player's picture, into the practice's own new folder.
  'practice-library.ts': [
    'await writeFile(path.join(targets.picturesFolder, pictureFileName(picture)), bytes);',
  ],
};

/** What is imported from files outside this folder that remove something. */
const IMPORTED: Record<string, string[]> = {
  // Removes the unfinished imports in the scratch folder of the library that opens.
  'imported.ts': ['recoverScratch', 'SongLibrary'],
  // Removes only its own temporary file.
  'library-setting.ts': ['writeFileAtomic', 'keepCopy'],
  'move-record.ts': ['writeFileAtomic'],
  // Read names, and touch no file.
  'move-fs.ts': ['isWorkDir'],
  'own-names.ts': ['atomicTemporaryTarget', 'asideOriginal'],
  // Packs the samples into the practice's own scratch folder, and names a picture.
  'practice-library.ts': ['ZipStream', 'createArchiveFile', 'pictureFileName'],
};

const files = readdirSync(FOLDER);
const codeOf = (file: string): string =>
  readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

function linesWith(pattern: RegExp): Record<string, string[]> {
  const found = files.flatMap((file) => {
    const lines = codeOf(path.join(FOLDER, file))
      .replace(/^import \{[^}]*\} from .*$/gm, (line) => (line.includes(' as ') ? line : ''))
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => pattern.test(line));
    return lines.length === 0 ? [] : [[file, lines] as const];
  });
  return Object.fromEntries(found);
}

it('removes files and folders in one place, and otherwise only what the app made for itself', () => {
  expect(linesWith(REMOVES)).toEqual(REMOVALS);
});

it('writes over nothing of the user', () => {
  expect(linesWith(OVERWRITES)).toEqual(WRITES);
  for (const file of files)
    for (const [call] of codeOf(path.join(FOLDER, file)).matchAll(/\bcopyFile\([^;]*;/g))
      expect(call).toContain('constants.COPYFILE_EXCL');
});

it('imports nothing else that removes files', () => {
  const found = files.flatMap((file) => {
    const imports = codeOf(path.join(FOLDER, file)).matchAll(
      /^import \{([^}]*)\} from '(\.\.\/[^']+)';/gm,
    );
    const names = [...imports].flatMap(([, list, from]) =>
      REMOVES.test(codeOf(path.join(FOLDER, from!)))
        ? list!.split(',').flatMap((name) => name.trim() || [])
        : [],
    );
    return names.length === 0 ? [] : [[file, names.sort()] as const];
  });
  const sorted = Object.entries(IMPORTED).map(([file, names]) => [file, names.toSorted()]);
  expect(Object.fromEntries(found)).toEqual(Object.fromEntries(sorted));
});

it('names every function of the file system it uses', () => {
  for (const file of files) {
    const text = readFileSync(path.join(FOLDER, file), 'utf8');
    expect(text, file).not.toMatch(/import (?:\* as )?\w+ from 'node:fs|import\('node:fs/);
  }
});
