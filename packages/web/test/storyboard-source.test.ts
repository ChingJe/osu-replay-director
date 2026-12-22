// What a difficulty's storyboard holds for the clips, as loaded from the beatmap set: pictures behind
// and in front of the objects and samples; a storyboard of samples alone is still a storyboard.
import { parseBeatmap } from '@ord/core';
import type { BeatmapSetManifest } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { loadStoryboardSource } from '../src/render/storyboard/storyboard-source.ts';

const MANIFEST: BeatmapSetManifest = { id: 'imported:set', files: {} };

async function sourceOf(events: string[]) {
  const osuText = osuFile({ events, hitObjects: ['100,100,1000,1,0,0:0:0:0:'] });
  return loadStoryboardSource({
    osuText,
    parsed: parseBeatmap(osuText, 'stable'),
    manifest: MANIFEST,
    fetchText: () => Promise.reject(new Error('no .osb')),
  });
}

describe('loadStoryboardSource', () => {
  it('tells the pictures behind and in front of the objects apart', async () => {
    const source = await sourceOf([
      'Sprite,Foreground,Centre,"a.png",0,0',
      ' F,0,0,1000,1',
      'Sprite,Overlay,Centre,"b.png",0,0',
      ' F,0,0,1000,1',
    ]);
    expect(source?.contents).toEqual({ back: true, front: true, samples: [] });
  });

  it('loads a storyboard of samples alone, which no clip draws', async () => {
    const source = await sourceOf(['Sample,500,0,"boom.wav",80']);
    expect(source?.contents).toEqual({
      back: false,
      front: false,
      samples: [{ time: 500, path: 'boom.wav', volume: 80, layer: 'Background' }],
    });
  });

  it('is null when the storyboard has nothing to draw or play', async () => {
    expect(await sourceOf([])).toBeNull();
    // A picture never shown is not drawn.
    expect(await sourceOf(['Sprite,Foreground,Centre,"a.png",0,0'])).toBeNull();
  });
});
