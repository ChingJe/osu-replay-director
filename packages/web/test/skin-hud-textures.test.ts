// A skin only skin elements use is loaded for what the HUD's parts draw, not for the playfield's
// pictures: the loaders ask for the images of the elements they need and no others.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSkinIni } from '@ord/core';
import type { FileIndex, SkinManifest } from '@ord/core';
import { createSkinResolver } from '../src/skin/index.ts';

const hoisted = vi.hoisted(() => ({ asked: [] as string[] }));

// Every picture fails to load, as a missing file does: the loaders then ask for a picture and
// make no texture, which is all that is counted here.
vi.mock('../src/fetch-image.ts', () => ({
  fetchImageBitmap: async (url: string) => {
    hoisted.asked.push(url);
    throw new Error('not a picture in this test');
  },
}));

const { loadHudSkinTextures, loadSkinTextures } = await import('../src/render/skin-textures.ts');

const NAMES = [
  // The playfield's own.
  'hitcircle',
  'approachcircle',
  'cursor',
  'hit300-0',
  'sliderb0',
  'default-0',
  // The HUD's.
  'scorebar-bg',
  'scorebar-colour-0',
  'scorebar-ki',
  'inputoverlay-key',
  'play-skip-0',
  'score-0',
  'score-comma',
  'scoreentry-0',
];

function resolver() {
  const files: FileIndex = {};
  for (const name of NAMES) files[`${name}.png`] = `${name}.png`;
  const manifest: SkinManifest = { id: 'imported:skin', files, ini: defaultSkinIni() };
  return createSkinResolver(manifest, null, null);
}

const names = (): string[] =>
  hoisted.asked
    .map((url) =>
      url
        .split('/')
        .at(-1)!
        .replace(/\.png$/, ''),
    )
    .sort();

beforeEach(() => {
  hoisted.asked.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('the textures a skin only skin elements use is loaded with', () => {
  it('asks for the HUD’s pictures and none of the playfield’s', async () => {
    await loadHudSkinTextures(resolver());
    const asked = names();
    expect(asked).toEqual(
      expect.arrayContaining([
        'scorebar-bg',
        'scorebar-colour-0',
        'scorebar-ki',
        'inputoverlay-key',
        'play-skip-0',
        'score-0',
        'score-comma',
        'scoreentry-0',
      ]),
    );
    for (const playfield of ['hitcircle', 'approachcircle', 'cursor', 'hit300-0', 'sliderb0']) {
      expect(asked, playfield).not.toContain(playfield);
    }
    // The hit circle's number font is the playfield's.
    expect(asked).not.toContain('default-0');
  });

  it('is a part of what the whole playfield loads', async () => {
    await loadSkinTextures(resolver());
    const all = names();
    hoisted.asked.length = 0;
    await loadHudSkinTextures(resolver());
    const some = names();
    expect(some.length).toBeLessThan(all.length);
    for (const name of some) expect(all).toContain(name);
  });

  it('answers as missing for what it did not load, and has no fonts to draw', async () => {
    const textures = await loadHudSkinTextures(resolver());
    expect(textures.image('cursor')).toBeNull();
    expect(textures.animation('hit300')).toEqual([]);
    expect(textures.font('hitCircle').size).toBe(0);
    expect(textures.bytes).toBe(0);
    textures.destroy();
  });
});
