import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { previewFiles } from '../src/cli/style-preview-files.ts';

let base: string;

beforeAll(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'ord-preview-files-'));
  const images = path.join(base, 'styles', 'character.made-up', 'images');
  await mkdir(images, { recursive: true });
  await writeFile(path.join(images, 'face.png'), 'the face');
  await mkdir(path.join(base, 'web'));
  await writeFile(path.join(base, 'web', 'page.html'), 'the page');
});

afterAll(() => rm(base, { recursive: true, force: true }));

it('gives the preview its page, the styles it draws and the pictures of the built-in styles only', async () => {
  const files = new Map([['images/own.png', Buffer.from('its own')]]);
  const answer = previewFiles(new Map([['abc', { files }]]), {
    webDist: path.join(base, 'web'),
    builtinStyles: path.join(base, 'styles'),
  });
  const read = async (url: string) => {
    const response = await answer(new Request(url));
    return response.ok ? response.text() : response.status;
  };
  expect(await read('ord://app/page.html')).toBe('the page');
  expect(await read('ord://style/abc/images/own.png')).toBe('its own');
  expect(await read('ord://builtin/styles/character.made-up/images/face.png')).toBe('the face');
  expect(await read('ord://builtin/styles/character.made-up/images/gone.png')).toBe(404);
  expect(await read('ord://style/abc/images/gone.png')).toBe(404);
  expect(await read('ord://imported/songs/set/audio.mp3')).toBe(404);
});
