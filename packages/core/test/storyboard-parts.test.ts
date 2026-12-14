// Which clip draws each layer of a storyboard, and what a storyboard holds for the clips: pictures
// behind the objects, pictures in front of them, and the samples it plays.
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { drawnPartOf, storyboardContents } from '../src/storyboard/parts.ts';

const osu = (events: string[]): string => `osu file format v14\n\n[Events]\n${events.join('\n')}\n`;

const contentsOf = (events: string[]) => storyboardContents(decodeStoryboard(osu(events)));

describe('drawnPartOf', () => {
  it('draws Overlay in front and the background layers and the numbered ones behind', () => {
    expect(drawnPartOf('Overlay')).toBe('front');
    for (const name of ['Background', 'Pass', 'Foreground', '6', '12', '-3']) {
      expect(drawnPartOf(name), name).toBe('back');
    }
  });

  it('draws no video, and the Fail layer behind the objects (shown only while failing)', () => {
    expect(drawnPartOf('Video')).toBeNull();
    expect(drawnPartOf('Fail')).toBe('back');
  });
});

describe('storyboardContents', () => {
  it('finds the pictures behind the objects, numbered layers included', () => {
    expect(contentsOf(['Sprite,Foreground,Centre,"a.png",0,0', ' F,0,0,1000,1'])).toEqual({
      back: true,
      front: false,
      samples: [],
    });
    expect(contentsOf(['Sprite,7,Centre,"a.png",0,0', ' F,0,0,1000,1'])).toEqual({
      back: true,
      front: false,
      samples: [],
    });
  });

  it('finds the pictures in front of the objects apart', () => {
    expect(contentsOf(['Sprite,Overlay,Centre,"a.png",0,0', ' F,0,0,1000,1'])).toEqual({
      back: false,
      front: true,
      samples: [],
    });
  });

  it('counts the Fail layer with the clip behind, as a storyboard without an Overlay always had', () => {
    expect(contentsOf(['Sprite,Fail,Centre,"a.png",0,0', ' F,0,0,1000,1']).back).toBe(true);
  });

  it('counts neither a picture without commands nor the video', () => {
    expect(
      contentsOf([
        'Sprite,Overlay,Centre,"a.png",0,0',
        'Video,0,"v.mp4"',
        'Sprite,Pass,Centre,"b.png",0,0',
      ]),
    ).toEqual({ back: false, front: false, samples: [] });
  });

  it('carries every sample with its time, file, volume and layer', () => {
    expect(
      contentsOf([
        'Sample,2000,3,"hit.wav",40',
        'Sample,500,4,"sb/boom.ogg"',
        'Sample,800,1,"fail.wav",100',
      ]).samples,
    ).toEqual(
      [
        { time: 2000, path: 'hit.wav', volume: 40, layer: 'Foreground' },
        { time: 800, path: 'fail.wav', volume: 100, layer: 'Fail' },
        { time: 500, path: 'sb/boom.ogg', volume: 100, layer: 'Overlay' },
      ].sort((a, b) => a.time - b.time),
    );
  });
});
