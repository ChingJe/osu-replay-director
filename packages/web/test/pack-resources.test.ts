import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import { PackResources } from '../src/render/hud/pack/pack-resources.ts';
import { packFontFamily } from '../src/render/hud/pack/pack-text.ts';

const PACK = {
  sha256: 'f'.repeat(64),
  needs: [],
  manifest: {
    id: 'test:score.fonts',
    fonts: {
      good: { file: 'fonts/good.woff2', family: 'Good Face', weight: 700, license: 'OFL-1.1' },
      bad: { file: 'fonts/bad.woff2', family: 'Bad Face', license: 'OFL-1.1' },
    },
    assets: { frame: { file: 'images/frame.png' } },
  },
} as unknown as InstalledStylePack;

const added: { family: string; weight: string }[] = [];

class FakeFace {
  readonly family: string;
  readonly weight: string;
  constructor(family: string, _source: string, descriptors: { weight: string }) {
    this.family = family;
    this.weight = descriptors.weight;
  }
  load(): Promise<FakeFace> {
    return this.family.includes('Bad')
      ? Promise.reject(new Error('not a font'))
      : Promise.resolve(this);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  added.length = 0;
});

function stubPage(): void {
  vi.stubGlobal('FontFace', FakeFace);
  vi.stubGlobal('document', { fonts: { add: (face: FakeFace) => added.push(face) } });
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: false, status: 404 }));
}

describe('the fonts and pictures of a pack', () => {
  it('adds each font under a name of its own and lets a failed one fall back, with a warning', async () => {
    stubPage();
    const warnings: string[] = [];
    const resources = new PackResources(PACK, (message) => warnings.push(message));
    expect(resources.loaded).toBe(false);
    await resources.ready;
    expect(resources.loaded).toBe(true);
    // The family carries the pack's hash, so no other pack's font can take its place.
    expect(added).toEqual([{ family: `ord-${'f'.repeat(12)}-Good Face`, weight: '700' }]);
    expect([...resources.fonts.keys()]).toEqual(['good']);
    expect(warnings).toHaveLength(2);
    expect(warnings.find((text) => text.includes('font bad'))).toContain(
      "drawn in the theme's body font",
    );
    expect(warnings.find((text) => text.includes('image frame'))).toContain('HTTP 404');
    expect(resources.images.size).toBe(0);
    expect(resources.problems).toEqual(warnings);
  });

  it("names the font a pack text uses: its own, or the theme's body font when it did not load", async () => {
    stubPage();
    const resources = new PackResources(PACK, () => {});
    await resources.ready;
    const own = packFontFamily('good', CLASSIC_THEME, resources);
    expect(own[0]).toBe(`ord-${'f'.repeat(12)}-Good Face`);
    const fallback = packFontFamily('bad', CLASSIC_THEME, resources);
    expect(fallback).toEqual(packFontFamily('body', CLASSIC_THEME, resources));
    expect(packFontFamily('numbers', CLASSIC_THEME, resources)).toEqual(
      packFontFamily('inter', CLASSIC_THEME, resources),
    );
    expect(packFontFamily('outfit', CLASSIC_THEME, resources)[0]).toBe('Outfit');
  });
});
