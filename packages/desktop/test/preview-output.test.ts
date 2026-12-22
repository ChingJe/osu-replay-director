import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OutputRefused, writePictures } from '../src/cli/preview-output.ts';

let root: string;
let target: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'ord-out-test-'));
  target = path.join(root, 'style');
  await mkdir(target);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const pic = (file: string, text = 'png'): { file: string; bytes: Buffer } => ({
  file,
  bytes: Buffer.from(text),
});

describe('the folder the preview writes into', () => {
  it('writes into a new folder and keeps a list of what it made', async () => {
    const out = path.join(root, 'out');
    expect(await writePictures(out, target, [pic('whole.png'), pic('a/start.png')])).toEqual([
      'whole.png',
      'a/start.png',
    ]);
    expect(await readFile(path.join(out, 'a', 'start.png'), 'utf8')).toBe('png');
  });

  it('removes the pictures of an earlier run that this run does not draw again', async () => {
    const out = path.join(root, 'out');
    await writePictures(out, target, [pic('a/start.png'), pic('a/old.png'), pic('b/x.png')]);
    await writePictures(out, target, [pic('a/start.png', 'new')]);
    expect(await readdir(path.join(out, 'a'))).toEqual(['start.png']);
    expect(await readdir(out)).not.toContain('b');
    expect(await readFile(path.join(out, 'a', 'start.png'), 'utf8')).toBe('new');
  });

  it('knows a folder whose name starts with two dots as one inside the style', async () => {
    const inside = path.join(target, '..pictures');
    await expect(writePictures(inside, target, [pic('whole.png')])).rejects.toBeInstanceOf(
      OutputRefused,
    );
    expect(await readdir(target)).toEqual([]);
  });

  it('refuses a folder that holds files it did not make, and leaves them', async () => {
    const out = path.join(root, 'mine');
    await mkdir(out);
    await writeFile(path.join(out, 'notes.txt'), 'keep');
    await expect(writePictures(out, target, [pic('whole.png')])).rejects.toBeInstanceOf(
      OutputRefused,
    );
    expect(await readFile(path.join(out, 'notes.txt'), 'utf8')).toBe('keep');
  });

  it('never writes through a link', async () => {
    const out = path.join(root, 'out');
    await writePictures(out, target, [pic('whole.png')]);
    const victim = path.join(root, 'victim.txt');
    await writeFile(victim, 'victim');
    // The list names whole.png, so it is removed; a link put there afterwards by hand is not followed.
    await rm(path.join(out, 'whole.png'));
    await symlink(victim, path.join(out, 'whole.png'));
    await expect(writePictures(out, target, [pic('whole.png', 'fresh')])).rejects.toBeInstanceOf(
      OutputRefused,
    );
    expect(await readFile(victim, 'utf8')).toBe('victim');
    // Nor is a list that is a link.
    await rm(path.join(out, 'whole.png'));
    const list = path.join(out, '.ord-style-preview.json');
    const elsewhere = path.join(root, 'list.json');
    await rename(list, elsewhere);
    const before = await readFile(elsewhere, 'utf8');
    await symlink(elsewhere, list);
    await writePictures(out, target, [pic('other.png')]);
    expect(await readFile(elsewhere, 'utf8')).toBe(before);
    const linked = path.join(root, 'linked');
    await symlink(out, linked);
    await expect(writePictures(linked, target, [pic('x.png')])).rejects.toBeInstanceOf(
      OutputRefused,
    );
  });

  it('refuses a file as the folder, and a folder inside the one being drawn', async () => {
    const file = path.join(root, 'file.txt');
    await writeFile(file, 'x');
    await expect(writePictures(file, target, [])).rejects.toBeInstanceOf(OutputRefused);
    await expect(writePictures(path.join(target, 'pics'), target, [])).rejects.toBeInstanceOf(
      OutputRefused,
    );
    await expect(writePictures(target, target, [])).rejects.toBeInstanceOf(OutputRefused);
  });
});
