import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const FOLDER = path.join(import.meta.dirname, '..', 'src', 'library');
const REMOVES = /\b(?:rm|rmdir|unlink)(?:Sync)?\b/;

/** Every line that removes something, by file. What is not `removeTwin`'s is no file of the user. */
const ALLOWED: Record<string, string[]> = {
  'remove-twin.ts': ['await unlink(files[0]);', 'await rmdir(folder);'],
  // `library-move.json`, the record of the move.
  'move-record.ts': [
    'if (next.move === null && next.left.length === 0) return rm(this.#file, { force: true });',
  ],
  // The file made to see whether a folder can be written.
  'move-fs.ts': ['await unlink(probe).catch(() => {});'],
  // The empty folders a library makes when it opens; a folder with anything in it stays.
  'library-setting.ts': [
    'for (const name of await readdir(dir)) await rmdir(path.join(dir, name));',
    'await rmdir(dir);',
  ],
};

function removals(file: string): string[] {
  const text = readFileSync(path.join(FOLDER, file), 'utf8');
  return text
    .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
    .replace(/^import \{[^}]*\} from .*$/gm, (line) => (line.includes(' as ') ? line : ''))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => REMOVES.test(line));
}

it('removes files and folders in one place, and otherwise only what the app made for itself', () => {
  const found = readdirSync(FOLDER).flatMap((file) => {
    const lines = removals(file);
    return lines.length === 0 ? [] : [[file, lines] as const];
  });
  expect(Object.fromEntries(found)).toEqual(ALLOWED);
});

it('names every function of the file system it uses', () => {
  for (const file of readdirSync(FOLDER)) {
    const text = readFileSync(path.join(FOLDER, file), 'utf8');
    expect(text, file).not.toMatch(/import (?:\* as )?\w+ from 'node:fs|import\('node:fs/);
  }
});
