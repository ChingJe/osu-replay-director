/**
 * A mod at a speed of its own in two elements on the same play: the one that writes the speed
 * keeps the skin's icon, the one that does not writes the mod.
 */
import {
  BUILTIN_PACKS,
  BUILTIN_THEMES,
  modIconRef,
  type ModIconLookup,
  type WidgetSources,
} from '@ord/core';
import { Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { ModIconStore } from '../src/render/media/mod-icon-store.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { HudState } from '../src/render/types.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import { useRecordingCanvases } from './recording-canvas.ts';
import { shownText, update } from './element-history.ts';

fakeTextMeasuring();
useRecordingCanvases();

const source = {
  manifest: BUILTIN_PACKS.find((pack) => pack.manifest.id === 'builtin:mods.arc')!.manifest,
  sha256: null,
} as const;

const lookup: ModIconLookup = (acronym) => ({
  image: modIconRef('skin:a', acronym),
  aspect: 1.3,
});
const picture = new Texture({ source: Texture.WHITE.source, label: 'mod-icon' });
const icons = {
  hold: () => () => {},
  subscribe: () => () => {},
  lookup: () => lookup,
  picture: () => ({ texture: picture, slice: null }),
} as unknown as ModIconStore;

const state = {
  client: 'lazer',
  widgets: { progress: { fraction: 0.5, elapsedMs: 1000, totalMs: 2000, intro: false } },
  widgetSources: {
    client: 'lazer',
    clockRate: 1.3,
    mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
    avatars: null,
  } as unknown as WidgetSources,
} as unknown as HudState;

function draw(speed: boolean): { text: string; icons: boolean } {
  const element = new PackElement({
    pack: source,
    options: { speed, align: 'right', shadow: true },
    theme: BUILTIN_THEMES.arc,
    hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
    media: new AssetMedia(),
    background: () => null,
    skinId: 'skin:a',
    modIcons: icons,
  });
  element.setVisible(true);
  element.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
  update(element, { time: 1000, hud: state });
  const text = shownText(element);
  element.destroy();
  return { text, icons: text.includes('mod-icon') };
}

describe('a Mods element of a play at a speed of its own', () => {
  beforeAll(() => preparePacks([source]));
  afterAll(() => packResources(source).retire(true));

  it('keeps the icon beside the speed it writes, and writes the mod when its Speed is off', () => {
    const written = draw(true);
    expect(written.icons).toBe(true);
    expect(written.text).toContain('1.30×');
    expect(written.text).not.toContain('"DT"');
    const bare = draw(false);
    expect(bare.icons).toBe(false);
    expect(bare.text).not.toContain('1.30×');
    expect(bare.text).toContain('"DT"');
  });
});
