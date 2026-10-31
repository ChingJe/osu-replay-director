/**
 * The pictures an export loads first: what was loaded is let go of when loading the rest fails,
 * so that a failed export holds no pictures.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleReplayJob } from '../../../test-support/export-job.ts';
import { loadExport } from '../src/export/export-load.ts';
import { windowAssetMedia } from '../src/render/media/asset-media.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the pictures of an export', () => {
  it('are let go of when the profile pictures fail to load', async () => {
    const media = windowAssetMedia();
    const releaseAssets = vi.fn();
    vi.spyOn(media, 'load').mockResolvedValue(releaseAssets);
    vi.spyOn(media, 'loadAvatars').mockRejectedValue(new Error('the pictures broke'));
    await expect(loadExport(sampleReplayJob())).rejects.toThrow('the pictures broke');
    expect(releaseAssets).toHaveBeenCalledOnce();
  });
});
