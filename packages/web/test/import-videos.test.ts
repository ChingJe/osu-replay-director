import { describe, expect, it, vi } from 'vitest';
import type { ImportVideoOffer } from '@ord/core';
import { chooseImportVideos } from '../src/shell/import/import-videos.ts';
import type { ImportVideosIo } from '../src/shell/import/import-videos.ts';
import { importVideosText, importVideosTitle } from '../src/shell/import/import-videos-dialog.ts';

const OFFER: ImportVideoOffer = { token: 'a', name: 'Artist - Song', bytes: 40 * 1024 * 1024 };

function io(offers: ImportVideoOffer[], answer: Awaited<ReturnType<ImportVideosIo['ask']>>) {
  return {
    list: vi.fn(async () => offers),
    ask: vi.fn(async () => answer),
    save: vi.fn(),
  };
}

describe('the question of an import with videos', () => {
  it('says one beatmap or how many have videos, and what the videos take', () => {
    expect(importVideosTitle(1)).toBe('This beatmap has a video');
    expect(importVideosTitle(3)).toBe('3 of these beatmaps have videos');
    expect(importVideosText(1, 38.2 * 1024 * 1024)).toBe(
      'Import the video too? It takes 38 MB. Without it, the beatmap video track stays empty for this beatmap.',
    );
    expect(importVideosText(2, 3 * 1024 * 1024)).toBe(
      'Import the videos too? They take 3.0 MB. Without them, the beatmap video track stays empty for these beatmaps.',
    );
  });

  it('follows the setting without asking when it says not to ask', async () => {
    for (const importBeatmapVideos of [false, true]) {
      const fake = io([OFFER], { videos: !importBeatmapVideos, dontAskAgain: false });
      const settings = { importBeatmapVideos, askBeatmapVideos: false };
      expect(await chooseImportVideos(settings, ['a'], fake)).toBe(importBeatmapVideos);
      expect(fake.list).not.toHaveBeenCalled();
      expect(fake.ask).not.toHaveBeenCalled();
    }
  });

  it('follows the setting when none of the files has a video', async () => {
    const fake = io([], null);
    const settings = { importBeatmapVideos: true, askBeatmapVideos: true };
    expect(await chooseImportVideos(settings, ['a', 'b'], fake)).toBe(true);
    expect(fake.list).toHaveBeenCalledWith(['a', 'b']);
    expect(fake.ask).not.toHaveBeenCalled();
  });

  it('asks once for the whole import, the setting being the default', async () => {
    const fake = io([OFFER, { ...OFFER, token: 'b' }], { videos: false, dontAskAgain: false });
    const settings = { importBeatmapVideos: true, askBeatmapVideos: true };
    expect(await chooseImportVideos(settings, ['a', 'b'], fake)).toBe(false);
    expect(fake.ask).toHaveBeenCalledTimes(1);
    expect(fake.ask).toHaveBeenCalledWith([OFFER, { ...OFFER, token: 'b' }], true);
    expect(fake.save).not.toHaveBeenCalled();
  });

  it('saves the answer and stops asking when "Don\'t ask again" is ticked', async () => {
    const fake = io([OFFER], { videos: true, dontAskAgain: true });
    const settings = { importBeatmapVideos: false, askBeatmapVideos: true };
    expect(await chooseImportVideos(settings, ['a'], fake)).toBe(true);
    expect(fake.save).toHaveBeenCalledWith({ importBeatmapVideos: true, askBeatmapVideos: false });
  });

  it('follows the setting when the listing fails', async () => {
    const fake = io([OFFER], null);
    fake.list.mockRejectedValue(new Error('no'));
    const settings = { importBeatmapVideos: true, askBeatmapVideos: true };
    expect(await chooseImportVideos(settings, ['a'], fake)).toBe(true);
    expect(fake.ask).not.toHaveBeenCalled();
  });

  it('cancels the import when the question is dismissed', async () => {
    const fake = io([OFFER], null);
    const settings = { importBeatmapVideos: false, askBeatmapVideos: true };
    expect(await chooseImportVideos(settings, ['a'], fake)).toBeNull();
    expect(fake.save).not.toHaveBeenCalled();
  });
});
