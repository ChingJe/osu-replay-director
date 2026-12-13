import { describe, expect, it } from 'vitest';
import { animationFramePath, storyboardFileName } from '../src/storyboard/file-name.ts';

describe('the name of the .osb file of a set', () => {
  const meta = {
    artist: 'Some Artist',
    title: 'A Song',
    creator: 'mapper',
    audioFilename: 'a.mp3',
  };

  it('is Artist - Title (Creator).osb', () => {
    expect(storyboardFileName(meta)).toBe('Some Artist - A Song (mapper).osb');
  });

  it('takes the audio file name for a beatmap without an artist, and leaves out empty brackets', () => {
    expect(storyboardFileName({ ...meta, artist: '', audioFilename: 'folder/track one.mp3' })).toBe(
      'track one (mapper).osb',
    );
    expect(storyboardFileName({ ...meta, creator: '' })).toBe('Some Artist - A Song.osb');
  });

  it('leaves out the characters a file name may not have', () => {
    expect(storyboardFileName({ ...meta, title: 'What? A "Song": 1/2 <b>|x*' })).toBe(
      'Some Artist - What A Song 12 bx (mapper).osb',
    );
  });
});

describe('the files of an animation', () => {
  it('puts the frame number before the dot', () => {
    expect(animationFramePath('sb/frame.png', 3)).toBe('sb/frame3.png');
  });

  it('puts it before every dot, as osu!lazer does', () => {
    expect(animationFramePath('a.b/c.d.png', 1)).toBe('a1.b/c1.d1.png');
  });
});
