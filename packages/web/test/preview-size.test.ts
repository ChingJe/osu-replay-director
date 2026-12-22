import { describe, expect, it } from 'vitest';
import { OUTPUT_RESOLUTIONS, outputSize } from '@ord/core';
import { previewSize } from '../src/studio/preview/preview-size.ts';

describe('the size the preview plays at', () => {
  it('is the video’s own up to 1080 pixels across its shorter side, and that from there on', () => {
    const sizes = OUTPUT_RESOLUTIONS.map((size) => previewSize(size));
    expect(sizes).toEqual([
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
      { width: 1920, height: 1080 },
      { width: 1920, height: 1080 },
    ]);
    const upright = OUTPUT_RESOLUTIONS.map((size) => previewSize(outputSize(size, 'vertical')));
    expect(upright).toEqual(sizes.map(({ width, height }) => ({ width: height, height: width })));
  });
});
