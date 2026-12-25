/** What Export PNG tells once the file is saved. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newThumbnailDesign } from '@ord/core';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';

vi.mock('../src/thumbnail/render.ts', () => ({ renderThumbnail: async () => ({}) }));
vi.mock('../src/render/media/mod-icon-store.ts', () => ({ windowModIcons: () => null }));
const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call }));

const { exportThumbnail } = await import('../src/thumbnail/export-png.ts');

const SCENE: ThumbnailScene = {
  design: newThumbnailDesign(),
  data: {
    values: { player: 'Ann', title: 'Song', diff: 'Hard' },
    mods: [],
    status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
  },
  pictures: { background: null, avatar: null, assets: new Map() },
};

beforeAll(() => {
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = (): object => ({});
      convertToBlob = async (): Promise<Blob> => new Blob([new Uint8Array([1])]);
    },
  );
});
afterAll(() => vi.unstubAllGlobals());

const exported = (lacking: 'values' | 'pictures' | null, bytes = 1024) => {
  call.mockResolvedValueOnce({ fileName: 'a.png', bytes });
  return exportThumbnail(SCENE, { width: 1280, height: 720 }, lacking);
};

describe('what is told after a PNG export', () => {
  it('is only that the file was saved, where nothing is lacking', async () => {
    expect(await exported(null)).toEqual({ told: 'Saved a.png · 1 KB', kind: 'success' });
  });

  it('warns that the file was saved without the values that could not be read', async () => {
    expect(await exported('values')).toEqual({
      told: 'Saved a.png · 1 KB. The thumbnail’s data could not be read: the thumbnail lacks its values.',
      kind: 'warning',
    });
  });

  it('warns of a picture that could not be read, beside the size limit', async () => {
    const saved = await exported('pictures', 3 * 1024 * 1024);
    expect(saved?.kind).toBe('warning');
    expect(saved?.told).toBe(
      'Saved a.png · 3.0 MB — over YouTube’s 2 MB limit for thumbnails; export 1280 × 720 to upload it. ' +
        'A picture of the thumbnail could not be read: the thumbnail was drawn without it.',
    );
  });
});
