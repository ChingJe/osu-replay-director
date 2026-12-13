import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { storyboardReplacesBackground } from '../src/storyboard/replaces-background.ts';

const osu = (events: string): string => `osu file format v14\n\n[Events]\n${events}\n`;

describe('storyboardReplacesBackground', () => {
  it('counts a bare sprite line with the background file', () => {
    const sb = decodeStoryboard(osu('Sprite,Background,Centre,"bg.jpg",320,240'));
    expect(storyboardReplacesBackground(sb, 'bg.jpg')).toBe(true);
  });

  it('compares without case and with both slashes alike', () => {
    const sb = decodeStoryboard(osu('Sprite,Background,Centre,"SB\\\\Bg.JPG",320,240'));
    expect(storyboardReplacesBackground(sb, 'sb/bg.jpg')).toBe(true);
    expect(storyboardReplacesBackground(sb, 'sb\\bg.jpg')).toBe(true);
  });

  it('counts a picture with commands', () => {
    const sb = decodeStoryboard(osu('Sprite,Background,Centre,"bg.jpg",320,240\n F,0,0,1000,0,1'));
    expect(storyboardReplacesBackground(sb, 'bg.jpg')).toBe(true);
  });

  it('does not count another file, another layer or no background', () => {
    const sb = decodeStoryboard(
      osu('Sprite,Foreground,Centre,"bg.jpg",320,240\nSprite,Background,Centre,"other.png",0,0'),
    );
    expect(storyboardReplacesBackground(sb, 'bg.jpg')).toBe(false);
    expect(storyboardReplacesBackground(sb, null)).toBe(false);
    expect(storyboardReplacesBackground(sb, '')).toBe(false);
  });
});
