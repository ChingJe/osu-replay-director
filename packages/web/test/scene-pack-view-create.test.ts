/**
 * `createScenePackView` gives back every picture it loaded when it cannot make the view: the
 * view that was never made cannot do it, so a failure here would leak the avatar and the
 * beatmap's background.
 */
import { CLASSIC_THEME, validateStylePack } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import type { Texture } from 'pixi.js';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import type { ScenePackSource } from '../src/scenes/scene-pack-view.ts';

fakeTextMeasuring();

const destroyed: string[] = [];

vi.mock('../src/scenes/scene-images.ts', () => ({
  loadTexture: (url: string | null) =>
    Promise.resolve(
      url === null ? null : ({ destroy: () => destroyed.push(url) } as unknown as Texture),
    ),
}));

let fontFails = false;
vi.mock('../src/render/hud/font.ts', () => ({
  loadHudFont: () => (fontFails ? Promise.reject(new Error('no font')) : Promise.resolve()),
}));

const { createScenePackView } = await import('../src/scenes/scene-pack-view.ts');

/** A scene pack that draws nothing but a text. */
function minimalScenePack(): StylePackManifest {
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'test:results.minimal',
    type: 'results',
    name: 'Minimal',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4000 },
    root: [{ type: 'text', id: 'name', text: '{player.name}', x: 10, y: 10, size: 20 }],
  } as unknown as StylePackManifest;
}

const opened: ScenePackSource[] = [];
afterAll(() => {
  for (const pack of opened) packResources(pack).retire(true);
});

async function source(manifest: StylePackManifest): Promise<ScenePackSource> {
  const result = validateStylePack(JSON.parse(JSON.stringify(manifest)), [], {
    allowBuiltin: false,
  });
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  const pack = { manifest: result.pack.manifest, sha256: null } as ScenePackSource;
  await preparePacks([pack as PackSource]);
  opened.push(pack);
  return pack;
}

describe('createScenePackView', () => {
  beforeEach(() => {
    destroyed.length = 0;
    fontFails = false;
  });

  it('destroys the pictures it loaded when the view cannot be made', async () => {
    const pack = await source(minimalScenePack());
    const broken = { ...sampleSceneData({ online: false, failed: false }), play: undefined };
    await expect(
      createScenePackView(
        { pack, options: {}, theme: CLASSIC_THEME, data: broken as never },
        { avatar: 'avatar', background: 'background' },
      ),
    ).rejects.toThrow();
    expect(destroyed.sort()).toEqual(['avatar', 'background']);
  });

  it('destroys the pictures it loaded when the font does not load', async () => {
    fontFails = true;
    const pack = await source(minimalScenePack());
    await expect(
      createScenePackView(
        {
          pack,
          options: {},
          theme: CLASSIC_THEME,
          data: sampleSceneData({ online: false, failed: false }),
        },
        { avatar: 'avatar', background: null },
      ),
    ).rejects.toThrow('no font');
    expect(destroyed).toEqual(['avatar']);
  });

  it('keeps the pictures for the view it made', async () => {
    const pack = await source(minimalScenePack());
    const view = await createScenePackView(
      {
        pack,
        options: {},
        theme: CLASSIC_THEME,
        data: sampleSceneData({ online: false, failed: false }),
      },
      { avatar: 'avatar', background: 'background' },
    );
    expect(destroyed).toEqual([]);
    view.destroy();
    expect(destroyed.sort()).toEqual(['avatar', 'background']);
  });
});
