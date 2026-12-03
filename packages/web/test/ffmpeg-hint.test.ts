import { describe, expect, it } from 'vitest';
import { FFMPEG_DOWNLOAD_PAGE, WINGET_COMMAND, ffmpegHint } from '../src/settings/ffmpeg-hint.ts';
import type { HintPart } from '../src/settings/ffmpeg-hint.ts';

const plain = (parts: HintPart[]) => parts.map((part) => part.text).join('');

describe('the hint under a missing ffmpeg', () => {
  it('gives the winget command and the download page on Windows', () => {
    const parts = ffmpegHint('win32');
    expect(parts).toContainEqual({ kind: 'code', text: 'winget install Gyan.FFmpeg' });
    expect(parts).toContainEqual({ kind: 'link', text: 'ffmpeg.org', href: FFMPEG_DOWNLOAD_PAGE });
    expect(WINGET_COMMAND).toBe('winget install Gyan.FFmpeg');
    expect(plain(parts)).toBe(
      'FFmpeg is not part of the app. Install it with winget install Gyan.FFmpeg or from ffmpeg.org, then choose Search again.',
    );
  });

  it('names the distribution’s package on Linux, not winget', () => {
    const parts = ffmpegHint('linux');
    expect(plain(parts)).toContain('your distribution’s ffmpeg package');
    expect(plain(parts)).not.toContain('winget');
    expect(parts.at(-1)).toEqual({ kind: 'text', text: ', then choose Search again.' });
  });

  it('gives the general line when the system is not known yet or is another', () => {
    for (const platform of [null, 'darwin', '']) {
      const text = plain(ffmpegHint(platform));
      expect(text).not.toContain('winget');
      expect(text).not.toContain('apt');
      expect(text).toContain('ffmpeg.org');
      expect(text.endsWith('then choose Search again.')).toBe(true);
    }
  });

  it('links only to the download page of ffmpeg itself', () => {
    for (const platform of ['win32', 'linux', null]) {
      const links = ffmpegHint(platform).filter((part) => part.kind === 'link');
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({ href: 'https://ffmpeg.org/download.html' });
    }
  });
});
