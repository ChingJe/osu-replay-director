/**
 * A storyboard that asks for the skin's pictures (`UseSkinSprites`) looks each picture up as
 * osu!lazer does: the skin elements of the beatmap's folder (unless the clip leaves them out), the
 * clip's skin, then the built-in skin, each by the whole path and then its last segment, the `@2x`
 * file first (drawn at half size); else the beatmap's own file, as any storyboard draws it. Each
 * skin its clips keep has pictures of its own, held under one budget with the others.
 */
import type { BeatmapSetManifest, FileIndex, SkinManifest } from '@ord/core';
import { defaultSkinIni, parseBeatmap } from '@ord/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';

const hoisted = vi.hoisted(() => ({
  made: [] as { url: string; scale: number }[],
}));

vi.mock('../src/render/skin-textures.ts', async (original) => ({
  ...(await original<typeof import('../src/render/skin-textures.ts')>()),
  // A 16 x 16 picture, whatever its URL; the scale is kept to be read back.
  loadImageTexture: async (url: string, scale: number) => {
    hoisted.made.push({ url, scale });
    return { url, scale, source: { pixelWidth: 16, pixelHeight: 16 } };
  },
  destroyImageTexture: () => {},
}));

const { findStoryboardPicture } = await import('../src/skin/index.ts');
const { loadStoryboardSource } = await import('../src/render/storyboard/storyboard-source.ts');

function index(paths: string[]): FileIndex {
  const files: FileIndex = {};
  for (const path of paths) files[path.normalize('NFC').toLowerCase()] = path;
  return files;
}

function skin(id: string, paths: string[]): SkinManifest {
  return { id, files: index(paths), ini: defaultSkinIni() };
}

const SET: BeatmapSetManifest = {
  id: 'imported:set',
  files: index(['sb/a.png', 'sb/b@2x.png', 'sb/b.png', 'sb/plain.png']),
};
const MINE = skin('imported:mine', ['sb/a.png', 'c@2x.png', 'c.png', 'sb/d.jpg', 'e.png']);
const CLEAN = skin('builtin:clean', ['f.png', 'e.png']);

const SET_URL = 'ord://imported/songs/set';
const MINE_URL = 'ord://imported/skins/mine';
const CLEAN_URL = 'ord://builtin/skins/clean';

describe('findStoryboardPicture', () => {
  const find = (path: string, beatmap: BeatmapSetManifest | null = SET) =>
    findStoryboardPicture(beatmap, [MINE, CLEAN], path);

  it("takes the beatmap folder's file first, its @2x form before it", () => {
    expect(find('sb/a.png')).toEqual({ url: `${SET_URL}/sb/a.png`, scale: 1 });
    expect(find('SB\\B.PNG')).toEqual({ url: `${SET_URL}/sb/b%402x.png`, scale: 2 });
  });

  it('then the skin, then the built-in skin, by the whole path and then its last segment', () => {
    expect(find('sb/d.jpg')).toEqual({ url: `${MINE_URL}/sb/d.jpg`, scale: 1 });
    expect(find('sb/c.png')).toEqual({ url: `${MINE_URL}/c%402x.png`, scale: 2 });
    expect(find('e.png')).toEqual({ url: `${MINE_URL}/e.png`, scale: 1 });
    expect(find('sb/f.png')).toEqual({ url: `${CLEAN_URL}/f.png`, scale: 1 });
  });

  it("leaves the beatmap's folder out when the clip ignores the beatmap skin", () => {
    expect(find('sb/a.png', null)).toEqual({ url: `${MINE_URL}/sb/a.png`, scale: 1 });
    expect(find('sb/b.png', null)).toBeNull();
  });

  it('is null when no source has it, also for names an object already has', () => {
    expect(find('sb/missing.png')).toBeNull();
    expect(find('constructor')).toBeNull();
  });
});

beforeEach(() => {
  hoisted.made.length = 0;
});

async function sourceOf() {
  const osuText = osuFile({
    general: { UseSkinSprites: 1 },
    events: [
      'Sprite,Foreground,Centre,"sb/a.png",0,0',
      ' F,0,0,1000,1',
      'Sprite,Foreground,Centre,"sb/c.png",0,0',
      ' F,0,0,1000,1',
      'Sprite,Foreground,Centre,"sb/plain.png",0,0',
      ' F,0,0,1000,1',
    ],
    hitObjects: ['100,100,1000,1,0,0:0:0:0:'],
  });
  const asked: string[] = [];
  const source = await loadStoryboardSource({
    osuText,
    parsed: parseBeatmap(osuText, 'stable'),
    manifest: SET,
    fetchText: () => Promise.reject(new Error('no .osb')),
    skinManifests: async (skinId) => {
      asked.push(skinId);
      if (skinId === 'imported:gone') throw new Error('no such skin');
      if (skinId === 'imported:flaky' && asked.length === 1) throw new Error('busy');
      return [MINE, CLEAN];
    },
  });
  return { source: source!, asked };
}

describe("a storyboard source's pictures for a skin", () => {
  it('draws the skin of the clip: its @2x pictures at half size, else the beatmap file', async () => {
    const { source, asked } = await sourceOf();
    expect(source.contents.skinSprites).toBe(true);
    const pictures = source.pictures({ skinId: 'imported:mine', ignoreBeatmapSkin: true });
    const names = new Set(['sb/a.png', 'sb/c.png', 'sb/plain.png'].map(pictures.name));
    await source.textures.prepare(names);
    expect(hoisted.made).toEqual(
      expect.arrayContaining([
        { url: `${MINE_URL}/sb/a.png`, scale: 1 },
        { url: `${MINE_URL}/c%402x.png`, scale: 2 },
        // Not in the skin: the beatmap's own file.
        { url: `${SET_URL}/sb/plain.png`, scale: 1 },
      ]),
    );
    expect(hoisted.made).toHaveLength(3);
    expect(pictures.texture('sb/c.png')).toMatchObject({ scale: 2 });
    // The skin's files are read once.
    source.pictures({ skinId: 'imported:mine', ignoreBeatmapSkin: true });
    expect(asked).toEqual(['imported:mine']);
  });

  it('holds the pictures of two skins apart, in the one set of textures', async () => {
    const { source, asked } = await sourceOf();
    const left = source.pictures({ skinId: 'imported:mine', ignoreBeatmapSkin: false });
    const right = source.pictures({ skinId: 'imported:mine', ignoreBeatmapSkin: true });
    expect(left.name('sb/a.png')).not.toBe(right.name('sb/a.png'));
    expect(left.name('./sb/a.png')).toBe(left.name('sb/a.png'));
    await source.textures.prepare(new Set([left.name('sb/a.png'), right.name('sb/a.png')]));
    expect(left.texture('sb/a.png')).toMatchObject({ url: `${SET_URL}/sb/a.png` });
    expect(right.texture('sb/a.png')).toMatchObject({ url: `${MINE_URL}/sb/a.png` });
    // One skin, read once, whichever way its clips set the switch.
    expect(asked).toEqual(['imported:mine']);
  });

  it('reads a skin again after a read that failed', async () => {
    const { source, asked } = await sourceOf();
    const pictures = source.pictures({ skinId: 'imported:flaky', ignoreBeatmapSkin: true });
    await source.textures.prepare(new Set([pictures.name('sb/plain.png')]));
    await source.textures.prepare(new Set([pictures.name('sb/c.png')]));
    expect(asked).toEqual(['imported:flaky', 'imported:flaky']);
    expect(pictures.texture('sb/c.png')).toMatchObject({ url: `${MINE_URL}/c%402x.png` });
  });

  it("draws the beatmap's files with no skin, and when the skin cannot be read", async () => {
    const { source } = await sourceOf();
    const plain = source.pictures(null);
    expect(plain.name('sb/a.png')).toBe('sb/a.png');
    const gone = source.pictures({ skinId: 'imported:gone', ignoreBeatmapSkin: true });
    await source.textures.prepare(new Set([gone.name('sb/c.png'), plain.name('sb/a.png')]));
    // `sb/c.png` is in no beatmap file: drawn as nothing.
    expect(hoisted.made).toEqual([{ url: `${SET_URL}/sb/a.png`, scale: 1 }]);
    expect(gone.texture('sb/c.png')).toBeNull();
  });
});
