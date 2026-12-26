/**
 * A card whose pack has an `asset` option shows the library file the option names: the view takes
 * the picture from the window's media (a fake here), takes each file once, shows nothing while
 * it is not loaded or when the option names none, and gives every file back when it is
 * destroyed.
 */
import { CLASSIC_THEME, validateStylePack } from '@ord/core';
import type { SceneData } from '@ord/core';
import { Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import type { AssetMedia, Picture } from '../src/render/media/asset-media.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { ScenePackView } from '../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../src/scenes/scene-pack-view.ts';

fakeTextMeasuring();

const FILE = 'c'.repeat(64);
const DATA: SceneData = sampleSceneData({ online: false, failed: false });

/** The window's media as the view uses it: which files it was asked for and let go of. */
function fakeMedia(loaded: boolean): {
  media: AssetMedia;
  used: string[];
  released: string[];
} {
  const used: string[] = [];
  const released: string[] = [];
  const media = {
    use: (key: string) => {
      used.push(key);
      return { key, textureAt: () => (loaded ? Texture.WHITE : null) } as unknown as Picture;
    },
    release: (picture: Picture) => released.push(picture.key),
    peek: () => undefined,
  } as unknown as AssetMedia;
  return { media, used, released };
}

async function open(
  picture: string,
  media: AssetMedia,
  data: SceneData = DATA,
  cover = false,
): Promise<{ view: ScenePackView; pack: ScenePackSource }> {
  const result = validateStylePack(
    JSON.parse(JSON.stringify(scenePackManifest('results', { picture: true, cover }))),
    [],
    { allowBuiltin: false },
  );
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  const pack = { manifest: result.pack.manifest, sha256: null } as ScenePackSource;
  await preparePacks([pack as PackSource]);
  const view = new ScenePackView({
    pack,
    options: { bar: true, colour: '#ff5050', size: 96, picture },
    theme: CLASSIC_THEME,
    data,
    images: { avatar: null, background: null },
    media,
  });
  view.layout({ width: 1920, height: 1080 });
  return { view, pack };
}

/** The sprites under `node` that show the white texture, the fake picture. */
function shownPictures(node: Container): Sprite[] {
  const found: Sprite[] = [];
  const walk = (current: Container): void => {
    if (current instanceof Sprite && current.texture === Texture.WHITE) found.push(current);
    for (const child of current.children) walk(child as Container);
  };
  walk(node);
  return found;
}

describe('the library file of a card', () => {
  it('draws the picture the option names, takes it once and gives it back', async () => {
    const { media, used, released } = fakeMedia(true);
    const { view, pack } = await open(FILE, media);
    view.update(1000, 4000);
    view.update(2000, 4000);
    expect(shownPictures(view.display)).toHaveLength(1);
    expect(used).toEqual([FILE]);
    expect(released).toEqual([]);
    view.destroy();
    expect(released).toEqual([FILE]);
    packResources(pack).retire(true);
  });

  it('draws nothing while the file is not loaded, and asks for none when no file is chosen', async () => {
    const waiting = fakeMedia(false);
    const first = await open(FILE, waiting.media);
    first.view.update(1000, 4000);
    expect(shownPictures(first.view.display)).toHaveLength(0);
    first.view.destroy();
    expect(waiting.released).toEqual([FILE]);
    const none = fakeMedia(true);
    const second = await open('', none.media);
    second.view.update(1000, 4000);
    expect(none.used).toEqual([]);
    second.view.destroy();
    packResources(second.pack).retire(true);
  });
});

describe('a picture of the osu! website in a card', () => {
  const COVER = 'https://assets.ppy.sh/user-profile-covers/7/example.jpeg';
  const withCover = (pictures: SceneData['pictures']): SceneData => {
    const data = sampleSceneData({ online: true, failed: false });
    data.player.online!.coverUrl = COVER;
    data.pictures = pictures;
    return data;
  };

  it('draws the downloaded cover by its hash, takes it once and gives it back', async () => {
    const { media, used, released } = fakeMedia(true);
    const { view, pack } = await open('', media, withCover({ [COVER]: FILE }), true);
    view.update(1000, 4000);
    view.update(2000, 4000);
    expect(shownPictures(view.display)).toHaveLength(1);
    // The website's pictures are the media's under their own key, not the library's.
    expect(used).toEqual([`picture:${FILE}`]);
    view.destroy();
    expect(released).toEqual([`picture:${FILE}`]);
    packResources(pack).retire(true);
  });

  it('asks for nothing when the cover was not downloaded', async () => {
    const { media, used } = fakeMedia(true);
    const { view, pack } = await open('', media, withCover({}), true);
    view.update(1000, 4000);
    expect(used).toEqual([]);
    expect(shownPictures(view.display)).toHaveLength(0);
    view.destroy();
    packResources(pack).retire(true);
  });
});
