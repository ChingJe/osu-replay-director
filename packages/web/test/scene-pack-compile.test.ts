/** A card drawn again and again from one style compiles it once; a replaced style is compiled anew. */
import { CLASSIC_THEME, compilePack, validateStylePack } from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import type { Texture } from 'pixi.js';
import { afterEach, expect, it, vi } from 'vitest';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { createSceneView } from '../src/scenes/create-scene-view.ts';

fakeTextMeasuring();

vi.mock('@ord/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@ord/core')>();
  return { ...core, compilePack: vi.fn(core.compilePack) };
});
vi.mock('../src/scenes/scene-images.ts', () => ({
  loadTexture: () => Promise.resolve<Texture | null>(null),
}));
vi.mock('../src/render/hud/font.ts', () => ({ loadHudFont: () => Promise.resolve() }));

const ID = 'test:results.compiled';

function installed(text: string, sha: string): InstalledStylePack {
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id: ID,
      type: 'results',
      name: 'Compiled',
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box: { width: 1920, height: 1080, resize: 'scale' },
      place: { x: 0, y: 0 },
      scene: { natural: 4000 },
      root: [{ type: 'text', id: 'name', text, x: 10, y: 10, size: 20 }],
    },
    [],
    { allowBuiltin: false },
  );
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  return { sha256: sha.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs };
}

async function draw(styleId: string, accent: string): Promise<void> {
  const view = await createSceneView(
    {
      styleId,
      options: {},
      theme: { ...CLASSIC_THEME, colours: { ...CLASSIC_THEME.colours, accent } },
    },
    sampleSceneData({ online: false, failed: false }),
    { avatar: null },
  );
  view.destroy();
}

afterEach(() => setInstalledPacks([]));

it('compiles the style of a card once over its changes, and once more when it is replaced', async () => {
  setInstalledPacks([installed('{player.name}', '1')]);
  for (const accent of ['#ff0000', '#00ff00', '#0000ff']) await draw(ID, accent);
  expect(compilePack).toHaveBeenCalledTimes(1);
  setInstalledPacks([installed('{player.name}!', '2')]);
  for (const accent of ['#ff0000', '#00ff00']) await draw(ID, accent);
  expect(compilePack).toHaveBeenCalledTimes(2);
  expect(vi.mocked(compilePack).mock.lastCall![0].root[0]).toMatchObject({
    text: '{player.name}!',
  });
});

it('compiles a built-in card style once', async () => {
  vi.mocked(compilePack).mockClear();
  for (const accent of ['#ff0000', '#00ff00', '#0000ff']) await draw('builtin:results.arc', accent);
  expect(compilePack).toHaveBeenCalledTimes(1);
});
