/**
 * The parts of the thumbnail workspace that hold state: the edits kept within a design's
 * limits, the pictures let go of once not shown, the data read again after it failed and
 * waited for by an export, the long texts laid out within a bound, and the studio drawing the
 * video again only for a change of the video.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  THUMBNAIL_LIMITS,
  keptThumbnailDesign,
  newElement,
  newThumbnailDesign,
  CLASSIC_THEME,
} from '@ord/core';
import type { TextElement, ThumbnailDesign, ThumbnailElement } from '@ord/core';
import { addElement, duplicateElement, updateElement } from '../src/thumbnail/design-edit.ts';
import { PictureCache } from '../src/thumbnail/pictures.ts';
import { layoutText } from '../src/thumbnail/render-text.ts';
import { ThumbnailSources } from '../src/thumbnail/thumbnail-sources.ts';
import type { SourceData } from '../src/thumbnail/source-data.ts';
import { sameVideo } from '../src/playback/video-look.ts';

const fetchImageBitmap = vi.hoisted(() => vi.fn());
vi.mock('../src/fetch-image.ts', () => ({ fetchImageBitmap }));

function full(): ThumbnailDesign {
  const design = newThumbnailDesign();
  let index = 1;
  while (design.layers.length < THUMBNAIL_LIMITS.layers) {
    design.layers.push(newElement('rect', `user-${index}`, `Box ${index++}`));
  }
  return design;
}

describe('edits of a thumbnail', () => {
  it('stay within what the design check takes', () => {
    const design = newThumbnailDesign();
    design.layers.push(newElement('text', 'user-1', 'Title'));
    const edited = updateElement(design, 'user-1', {
      x: 99_999,
      w: -5,
      rotation: 720 + 30,
      style: { ...(design.layers[0] as TextElement).style, size: 5000 },
    } as Partial<TextElement>);
    const title = edited.layers.find((element) => element.id === 'user-1') as TextElement;
    expect(title).toMatchObject({ x: 4096, w: 0, rotation: 30 });
    expect(title.style.size).toBe(400);
    // What the check takes is kept whole.
    expect(keptThumbnailDesign(edited, CLASSIC_THEME)).toEqual({ design: edited, dropped: 0 });
  });

  it('add and duplicate nothing past the limit of layers', () => {
    const design = full();
    expect(addElement(design, 'text', 'One more')).toBeNull();
    expect(duplicateElement(design, 'user-1')).toBeNull();
    design.layers.pop();
    expect(addElement(design, 'text', 'One more')?.design.layers).toHaveLength(
      THUMBNAIL_LIMITS.layers,
    );
  });
});

describe('the pictures of a workspace', () => {
  it('are decoded once, and closed once no longer shown', async () => {
    const closed: string[] = [];
    const read = vi.fn(async (url: string) => ({ close: () => closed.push(url) }) as never);
    const cache = new PictureCache(read);
    const a = await cache.get('ord://a');
    expect(await cache.get('ord://a')).toBe(a);
    await cache.get('ord://b');
    expect(read).toHaveBeenCalledTimes(2);
    cache.keepOnly(new Set(['ord://b']));
    await Promise.resolve();
    expect(closed).toEqual(['ord://a']);
    expect(cache.urls()).toEqual(['ord://b']);
    cache.dispose();
    await Promise.resolve();
    expect(closed).toEqual(['ord://a', 'ord://b']);
  });

  it('let go of one being read when it is no longer wanted', async () => {
    const closed: string[] = [];
    let finish!: () => void;
    const read = (url: string) =>
      new Promise<ImageBitmap>((resolve) => {
        finish = () => resolve({ close: () => closed.push(url) } as never);
      });
    const cache = new PictureCache(read);
    const loading = cache.get('ord://a');
    cache.keepOnly(new Set());
    finish();
    expect(await loading).toBeNull();
    expect(closed).toEqual(['ord://a']);
  });
});

describe('the data of a workspace', () => {
  const DATA: SourceData = {
    facts: {
      values: { player: 'P' },
      status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
    },
    backgroundUrl: null,
    avatarUrl: null,
    label: 'P — Song',
  };

  it('is read again after it failed, and waited for', async () => {
    const projectData = vi
      .fn<() => Promise<SourceData>>()
      .mockRejectedValueOnce(new Error('not yet'))
      .mockResolvedValue(DATA);
    const changed = vi.fn();
    const sources = new ThumbnailSources({
      projectData,
      toast: () => {},
      changed,
    });
    const design = newThumbnailDesign();
    sources.follow(design);
    expect(sources.label).toBe('Reading the data…');
    await sources.ready();
    expect(sources.failed).toBe(true);
    expect(sources.label).toBe('The data could not be read');
    // Followed again without asking: not read again.
    sources.follow(design);
    await sources.ready();
    expect(projectData).toHaveBeenCalledTimes(1);
    sources.retry();
    sources.follow(design);
    await sources.ready();
    expect(sources.data).toBe(DATA);
    expect(sources.label).toBe('P — Song');
    expect(changed).toHaveBeenCalled();
    sources.dispose();
  });

  it('is read again when it was partial, on return and for an export, until it is whole', async () => {
    const partial: SourceData = { ...DATA, partial: true };
    const projectData = vi.fn(async () => partial);
    const retry = vi.fn();
    const sources = new ThumbnailSources({
      projectData,
      retry,
      toast: () => {},
      changed: () => {},
    });
    const design = newThumbnailDesign();
    sources.follow(design);
    await sources.ready();
    sources.follow(design);
    await sources.ready();
    expect(projectData).toHaveBeenCalledTimes(1);
    expect(sources.lacking).toBe('values');

    retry.mockClear();
    sources.retry();
    sources.follow(design);
    expect(sources.data).toBe(partial);
    sources.follow(design);
    await sources.ready();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(projectData).toHaveBeenCalledTimes(2);

    expect(await sources.readWhole(design)).toBe('values');
    expect(projectData).toHaveBeenCalledTimes(3);
    projectData.mockResolvedValue(DATA);
    expect(await sources.readWhole(design)).toBeNull();
    expect(sources.data).toBe(DATA);
    expect(await sources.readWhole(design)).toBeNull();
    expect(projectData).toHaveBeenCalledTimes(4);
    sources.dispose();
  });

  it('reads the pictures that could not be read again when asked, and only then', async () => {
    const hash = 'c'.repeat(64);
    const bitmap = { width: 1280, height: 720, close: () => {} } as ImageBitmap;
    fetchImageBitmap.mockRejectedValue(new Error('busy'));
    const changed = vi.fn();
    const sources = new ThumbnailSources({
      projectData: async () => ({ ...DATA, backgroundUrl: 'ord://background' }),
      toast: () => {},
      changed,
    });
    const design = newThumbnailDesign();
    design.layers.push({
      ...newElement('image', 'one', 'One'),
      source: { sha256: hash, type: 'png', name: 'c.png' },
    } as ThumbnailElement);
    sources.follow(design);
    await sources.ready();
    expect(sources.lacking).toBe('pictures');
    fetchImageBitmap.mockReset().mockResolvedValue(bitmap);
    sources.follow(design);
    await sources.ready();
    expect(fetchImageBitmap).not.toHaveBeenCalled();
    changed.mockClear();
    sources.retry();
    sources.follow(design);
    await sources.ready();
    expect(sources.pictures().background).toBe(bitmap);
    expect(sources.pictures().assets.get(hash)).toBe(bitmap);
    expect(sources.lacking).toBeNull();
    expect(changed).toHaveBeenCalled();
    sources.dispose();
  });
});

describe('long texts', () => {
  it('are laid out within a bound of words', () => {
    const measure = vi.fn((text: string, size: number) => text.length * size * 0.5);
    const text = Array.from({ length: 1000 }, () => 'w').join(' ');
    const layout = layoutText(
      text,
      { size: 40, uppercase: false, fit: false, tracking: 0 },
      100,
      measure,
    );
    expect(measure.mock.calls.length).toBeLessThan(700);
    expect(layout.lines.join(' ').split(' ').length).toBeLessThanOrEqual(300);
  });
});

describe('the video drawn again', () => {
  it('only for a change of the video, not of the thumbnail alone', () => {
    const video = { scenes: {}, timeline: {} } as never as Parameters<typeof sameVideo>[0];
    expect(sameVideo(video, { ...video })).toBe(true);
    expect(sameVideo(video, { ...video, timeline: {} as never })).toBe(false);
  });
});
