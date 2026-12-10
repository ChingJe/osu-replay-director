import { describe, expect, it } from 'vitest';
import { playFileNameValues } from '../src/export/play-file-name.ts';
import { bpmToken, countToken, placeToken, ppToken, starsToken } from '../src/play-tokens.ts';
import { sceneFacts } from '../src/thumbnail/thumbnail-data.ts';
import { formatStars } from '../src/star-colors.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

describe('the token values of a play', () => {
  it('write the pp rounded, and nothing where it is not known', () => {
    expect(ppToken(584.4)).toBe('584');
    expect(ppToken(584.5)).toBe('585');
    expect(ppToken(0)).toBe('0');
    expect(ppToken(null)).toBe('');
    expect(ppToken(undefined)).toBe('');
  });

  it('write a count as it is, and nothing where it is not known', () => {
    expect(countToken(0)).toBe('0');
    expect(countToken(9288)).toBe('9288');
    expect(countToken(null)).toBe('');
    expect(countToken(undefined)).toBe('');
  });

  it('write the BPM rounded, and nothing where it is not known', () => {
    expect(bpmToken(179.6)).toBe('180');
    expect(bpmToken(null)).toBe('');
    expect(bpmToken(undefined)).toBe('');
  });

  it('write the stars as every star text does, and nothing where they are not known', () => {
    expect(starsToken(5.678)).toBe(formatStars(5.678));
    expect(starsToken(5.678)).toBe('5.67');
    expect(starsToken(0)).toBe('0.00');
    expect(starsToken(null)).toBe('');
    expect(starsToken(undefined)).toBe('');
  });

  it('write the place without a #, and nothing where it is not known', () => {
    expect(placeToken(12)).toBe('12');
    expect(placeToken(null)).toBe('');
    expect(placeToken(undefined)).toBe('');
  });

  it('give the thumbnail and the file name the same pp', () => {
    const data = sampleSceneData({ online: true, failed: false });
    const withPp = { ...data, play: { ...data.play, pp: 584.4, fcPp: 590.5, auto: false } };
    expect(sceneFacts(withPp, 'skin', 0, null).values.pp).toBe('584');
    expect(sceneFacts(withPp, 'skin', 0, null).values.fcpp).toBe('591');
    const noPp = { ...data, play: { ...data.play, pp: null, fcPp: null, auto: false } };
    expect(sceneFacts(noPp, 'skin', 0, null).values.pp).toBe('');
    expect(sceneFacts(noPp, 'skin', 0, null).values.fcpp).toBe('');
    const auto = playFileNameValues(
      { artist: 'A', title: 'T', version: 'D' },
      { autoMods: [], now: 0 },
    );
    expect(auto.pp).toBe('');
  });
});
