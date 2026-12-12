import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trashItem } from '../src/files/trash.ts';

let folder: string | null = null;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = null;
});

describe('trashItem', () => {
  it('gives the item to the system trash when no test folder is named', async () => {
    const systemTrash = vi.fn(async () => {});
    await trashItem('/some/item', systemTrash);
    expect(systemTrash).toHaveBeenCalledWith('/some/item');
  });

  it('moves the item into the test folder instead, leaving the system trash alone', async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'ord-trash-'));
    const item = path.join(folder, 'video.mp4');
    await writeFile(item, 'x');
    const target = path.join(folder, 'bin', 'deeper');
    const systemTrash = vi.fn(async () => {});
    await trashItem(item, systemTrash, target);
    expect(systemTrash).not.toHaveBeenCalled();
    const moved = await readdir(target);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatch(/^\d+-video\.mp4$/);
    expect(await readdir(folder)).toEqual(['bin']);
  });
});
