import { describe, expect, it, vi } from 'vitest';
import { openFolder } from '../src/files/open-folder.ts';

describe('openFolder', () => {
  it('opens the folder and resolves when the system reports no problem', async () => {
    const openPath = vi.fn(async () => '');
    await expect(openFolder('/videos', openPath)).resolves.toBeUndefined();
    expect(openPath).toHaveBeenCalledWith('/videos');
  });

  it('rejects with the problem the system reports', async () => {
    await expect(openFolder('/gone', async () => 'Failed to open path')).rejects.toThrow(
      'The folder could not be opened: Failed to open path',
    );
  });
});
