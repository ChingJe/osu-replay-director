/**
 * A card drawn from a pack with the mod icons of a skin: it reads the icons from the store while
 * it draws (and holds the skin until it is destroyed), says `play.hasModIcons` once the skin has
 * loaded, and a card with no skin, or another skin, is not changed by it.
 */
import { CLASSIC_THEME, validateStylePack } from '@ord/core';
import type { SkinManifest, StylePackManifest } from '@ord/core';
import { fileIndexKey } from '@ord/core';
import { Texture, Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterAll, describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { ModIconStore } from '../src/render/media/mod-icon-store.ts';
import type { DecodedIcon, ModIconIo } from '../src/render/media/mod-icon-store.ts';
import { ScenePackView } from '../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../src/scenes/scene-pack-view.ts';

fakeTextMeasuring();

/** A results pack that says whether the play's mods have icons, and how many badges it lists. */
const MANIFEST = {
  format: 'osu-replay-director/style',
  formatVersion: 3,
  id: 'test:results.icons',
  type: 'results',
  name: 'Icons',
  version: '1.0.0',
  author: 'tester',
  license: 'CC0-1.0',
  box: { width: 1920, height: 1080, resize: 'scale' },
  place: { x: 0, y: 0 },
  scene: { natural: 4000 },
  root: [
    {
      type: 'text',
      id: 'icons',
      text: "{play.hasModIcons == true ? 'icons' : 'badges'}",
      x: 0,
      y: 0,
      size: 20,
    },
  ],
} as unknown as StylePackManifest;

const SKIN_A = 'imported:a';
const SKIN_B = 'imported:b';

const icon = (): DecodedIcon => ({
  rgba: new Uint8ClampedArray(10 * 10 * 4).fill(255),
  width: 10,
  height: 10,
  crop: async () => new Texture(),
  discard: () => {},
});

/** A store where skin A has an icon for HD (a play's first mod) and skin B has none. */
function store(): { store: ModIconStore; loads: string[] } {
  const loads: string[] = [];
  const names = (skin: string) => (skin === SKIN_A ? ['selection-mod-hidden.png'] : ['cursor.png']);
  const io: ModIconIo = {
    manifest: async (id) => {
      loads.push(id);
      return {
        id,
        name: id,
        files: Object.fromEntries(names(id).map((name) => [fileIndexKey(name), name])),
        ini: {},
      } as unknown as SkinManifest;
    },
    fetch: async () => new Uint8Array([1]),
    decode: async () => icon(),
  };
  return { store: new ModIconStore(io), loads };
}

async function open(
  skinId: string | undefined,
  modIcons: ModIconStore,
): Promise<{ view: ScenePackView; pack: ScenePackSource }> {
  const result = validateStylePack(JSON.parse(JSON.stringify(MANIFEST)), [], {
    allowBuiltin: false,
  });
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  const pack = { manifest: result.pack.manifest, sha256: null } as ScenePackSource;
  await preparePacks([pack as PackSource]);
  const view = new ScenePackView({
    pack,
    options: {},
    theme: CLASSIC_THEME,
    data: sampleSceneData({ online: false, failed: false }),
    images: { avatar: null, background: null },
    skinId,
    modIcons,
  });
  view.layout({ width: 1920, height: 1080 });
  return { view, pack };
}

function say(view: ScenePackView): string {
  const found: string[] = [];
  const walk = (node: Container): void => {
    if (node instanceof Text) found.push(node.text);
    for (const child of node.children) walk(child as Container);
  };
  walk(view.display);
  return found[0] ?? '';
}

describe('a card with the mod icons of a skin', () => {
  let pack: ScenePackSource | null = null;
  afterAll(() => {
    if (pack !== null) packResources(pack).retire(true);
  });

  it('draws text badges until the skin has loaded, then the icons, without being told to', async () => {
    const { store: icons } = store();
    const opened = await open(SKIN_A, icons);
    pack = opened.pack;
    opened.view.update(100, 4000);
    expect(say(opened.view)).toBe('badges');
    await icons.ready([SKIN_A]);
    opened.view.update(100, 4000);
    expect(say(opened.view)).toBe('icons');
    opened.view.destroy();
  });

  it('draws badges with no skin chosen and does not read any skin', async () => {
    const { store: icons, loads } = store();
    const { view } = await open(undefined, icons);
    view.update(100, 4000);
    expect(say(view)).toBe('badges');
    expect(loads).toEqual([]);
    view.destroy();
  });

  it('draws badges for a skin that has no icon of the play’s mods', async () => {
    const { store: icons } = store();
    const { view } = await open(SKIN_B, icons);
    await icons.ready([SKIN_B]);
    view.update(100, 4000);
    expect(say(view)).toBe('badges');
    view.destroy();
  });

  it('keeps two cards apart: the card of one skin does not change the card of the other', async () => {
    const { store: icons } = store();
    const withIcons = await open(SKIN_A, icons);
    const plain = await open(undefined, icons);
    await icons.ready([SKIN_A]);
    withIcons.view.update(100, 4000);
    plain.view.update(100, 4000);
    expect([say(withIcons.view), say(plain.view)]).toEqual(['icons', 'badges']);
    withIcons.view.destroy();
    plain.view.destroy();
  });

  it('holds the skin while it draws and lets it go when destroyed', async () => {
    const { store: icons } = store();
    const { view } = await open(SKIN_A, icons);
    expect(icons.skins()).toContain(SKIN_A);
    const pinned = (icons as unknown as { pins: Map<string, number> }).pins;
    expect(pinned.get(SKIN_A)).toBe(1);
    view.destroy();
    expect(pinned.has(SKIN_A)).toBe(false);
  });
});
