import { describe, expect, it, vi } from 'vitest';
import { playVideo } from '../src/files/play-video.ts';

describe('playVideo', () => {
  it('opens the video with the system', async () => {
    const openPath = vi.fn(async () => '');
    await expect(playVideo('/videos/a.mp4', openPath)).resolves.toBeUndefined();
    expect(openPath).toHaveBeenCalledWith('/videos/a.mp4');
  });

  it('rejects with what the system says when it cannot', async () => {
    await expect(playVideo('/videos/a.mp4', async () => 'No application')).rejects.toMatchObject({
      code: 'NO_PLAYER',
      cause: 'No application',
    });
  });

  it('starts no program, whatever an edited queue file names', async () => {
    const openPath = vi.fn(async () => '');
    for (const file of ['/videos/a.exe', '/videos/a.mp4.bat', '/videos/mp4']) {
      await expect(playVideo(file, openPath)).rejects.toThrow('Only a video');
    }
    expect(openPath).not.toHaveBeenCalled();
  });
});
