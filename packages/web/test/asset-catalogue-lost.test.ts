/**
 * How an export job lists a file the library no longer has: with the name and kind it had in this
 * session when that kind suits the element, else as the first kind the element's option takes, so
 * that the job is valid and the export draws its "Media offline" placeholder.
 */
import { describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { AssetInfo, PlacedElement, VideoLayout } from '@ord/core';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const { forgetAsset, layoutAssets, rememberAsset } =
  await import('../src/assets/asset-catalogue.ts');

/** The default layout with one element of `type` that names `sha256`. */
function layoutWith(type: 'image' | 'video', sha256: string): VideoLayout {
  const layout = defaultLayout();
  layout.elements.push({
    ...layout.elements.find((element) => element.id === 'pp')!,
    id: 'custom-1',
    type,
    styleId: type === 'image' ? 'builtin:image.plain' : 'builtin:video.plain',
    options:
      type === 'image'
        ? { file: sha256, fit: 'contain' }
        : { file: sha256, fit: 'contain', loop: true, audio: 'muted', volume: 100 },
    rect: { x: 0, y: 0, width: 100, height: 100 },
  } satisfies PlacedElement);
  return layout;
}

const info = (sha256: string, type: AssetInfo['type'], name: string): AssetInfo => ({
  sha256,
  type,
  name,
  bytes: 10,
  durationMs: null,
  lastUsedMs: 0,
});

describe('a file the library lost', () => {
  it('is listed with the kind and name it had in this session', () => {
    const sha256 = '1'.repeat(64);
    rememberAsset(info(sha256, 'webm', 'Intro.webm'));
    forgetAsset(sha256);
    const listed = layoutAssets({ layout: layoutWith('video', sha256) }, new Map());
    expect(listed).toEqual([{ sha256, type: 'webm', name: 'Intro.webm' }]);
    const gif = '2'.repeat(64);
    rememberAsset(info(gif, 'gif', 'wave.gif'));
    forgetAsset(gif);
    expect(layoutAssets({ layout: layoutWith('image', gif) }, new Map())).toEqual([
      { sha256: gif, type: 'gif', name: 'wave.gif' },
    ]);
  });

  it('is listed as the first kind the element takes when its earlier kind does not suit it', () => {
    // A picture that is now the file of a video element: the job needs a video kind.
    const sha256 = '3'.repeat(64);
    rememberAsset(info(sha256, 'png', 'was-a-picture.png'));
    forgetAsset(sha256);
    expect(layoutAssets({ layout: layoutWith('video', sha256) }, new Map())).toEqual([
      { sha256, type: 'mp4', name: 'was-a-picture.png' },
    ]);
  });

  it('is a PNG named by its hash when the page never knew it, for a picture; an MP4 for a video', () => {
    const picture = '4'.repeat(64);
    const video = '5'.repeat(64);
    expect(layoutAssets({ layout: layoutWith('image', picture) }, new Map())).toEqual([
      { sha256: picture, type: 'png', name: '444444444444…' },
    ]);
    const listed = layoutAssets({ layout: layoutWith('video', video) }, new Map());
    expect(listed).toEqual([{ sha256: video, type: 'mp4', name: '555555555555…' }]);
  });
});
