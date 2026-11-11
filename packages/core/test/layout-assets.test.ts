import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, defaultLayout, jobAssetHashes, jobAssetTypes } from '@ord/core';
import type { PlacedElement, VideoLayout } from '@ord/core';

const PICTURE = 'a'.repeat(64);
const VIDEO = 'b'.repeat(64);

/** The default layout with a picture element and a video element that name `PICTURE` and `VIDEO`. */
function layoutWithMedia(): VideoLayout {
  const layout = defaultLayout();
  const base = layout.elements.find((element) => element.id === 'pp')!;
  const element = (patch: Partial<PlacedElement>): PlacedElement => ({
    ...base,
    rect: { x: 0, y: 0, width: 100, height: 100 },
    ...patch,
  });
  layout.elements.push(
    element({
      id: 'custom-picture',
      type: 'image',
      styleId: 'builtin:image.plain',
      options: { file: PICTURE, fit: 'contain' },
    }),
    element({
      id: 'custom-video',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: VIDEO, fit: 'contain', loop: true, audio: 'muted', volume: 100 },
    }),
  );
  return layout;
}

describe('jobAssetTypes', () => {
  it('gives each file the kinds the options naming it accept, a picture first as a PNG', () => {
    const types = jobAssetTypes(layoutWithMedia(), BUILTIN_STYLES);
    expect([...types.keys()].sort()).toEqual([PICTURE, VIDEO]);
    expect(types.get(PICTURE)![0]).toBe('png');
    expect(types.get(PICTURE)).toEqual(['png', 'jpeg', 'webp', 'gif']);
    expect(types.get(VIDEO)).toEqual(['mp4', 'webm', 'mov', 'mkv']);
  });

  it('names the same files as jobAssetHashes, and none for a layout without media', () => {
    const layout = layoutWithMedia();
    expect([...jobAssetTypes(layout).keys()].sort()).toEqual([...jobAssetHashes(layout)].sort());
    expect(jobAssetTypes(defaultLayout()).size).toBe(0);
  });

  it('leaves only the kinds that every option naming a file accepts', () => {
    const layout = layoutWithMedia();
    const base = layout.elements.find((element) => element.id === 'custom-picture')!;
    // A video element that names the picture's file: no kind suits both.
    layout.elements.push({
      ...base,
      id: 'custom-confused',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: PICTURE, fit: 'contain', loop: true, audio: 'muted', volume: 100 },
    });
    expect(jobAssetTypes(layout).get(PICTURE)).toEqual([]);
  });
});
