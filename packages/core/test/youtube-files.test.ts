import { expect, it } from 'vitest';
import { withYoutubeFiles, youtubeFileText } from '../src/export/youtube-files.ts';
import { DEFAULT_YOUTUBE_TEMPLATES, youtubeText } from '../src/thumbnail/youtube-text.ts';

it('writes the title on the first line, an empty line, then the description', () => {
  const templates = { title: '{player} | {title}', description: 'One\n{pp}pp\n\nTwo' };
  const text = youtubeText(templates, { player: 'Ann', title: 'Song', pp: '727' });
  expect(youtubeFileText(text)).toBe('Ann | Song\n\nOne\n727pp\n\nTwo\n');
});

it('keeps the first line for the title when nothing is known', () => {
  const lines = youtubeFileText(youtubeText(DEFAULT_YOUTUBE_TEMPLATES, {})).split('\n');
  expect(lines[0]).toBe('');
  expect(lines[1]).toBe('');
  expect(lines[2]).toMatch(/^Made with/);
});

it('names the files after the video’s', () => {
  expect(withYoutubeFiles('Song (2).mp4')).toBe('Song (2).mp4 + .png + .txt');
});
