import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import {
  PackResources,
  packResources,
  preparePacks,
  retainPackResources,
} from '../src/render/pack/pack-resources.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { keptPart } from '../src/render/pack/pack-images.ts';
import { packFontFamily } from '../src/render/pack/pack-text.ts';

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
const deleted: unknown[] = [];

class FakeFace {
  readonly family: string;
  readonly weight: string;
  constructor(family: string, _source: ArrayBuffer, descriptors: { weight: string }) {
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
  vi.useRealTimers();
  added.length = 0;
  deleted.length = 0;
});

function stubPage(): void {
  vi.stubGlobal('FontFace', FakeFace);
  vi.stubGlobal('document', {
    fonts: {
      add: (face: FakeFace) => added.push(face),
      delete: (face: unknown) => deleted.push(face),
    },
  });
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(
      url.includes('/fonts/')
        ? { ok: true, status: 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) }
        : { ok: false, status: 404 },
    ),
  );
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
    expect(resources.missing).toEqual(['images/frame.png']);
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

  it('frees the fonts of a pack that is not kept a while after the last element, not at once', async () => {
    stubPage();
    vi.useFakeTimers();
    const pack = { ...PACK, sha256: 'e'.repeat(64) } as InstalledStylePack;
    const resources = packResources(pack);
    await resources.ready;
    resources.acquire();
    retainPackResources(new Set());
    await vi.advanceTimersByTimeAsync(60_000);
    // Still drawn from: kept.
    expect(deleted).toHaveLength(0);
    expect(packResources(pack)).toBe(resources);
    // An element made again at once finds all of it there.
    resources.release();
    await vi.advanceTimersByTimeAsync(1000);
    resources.acquire();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(deleted).toHaveLength(0);
    // Installed: kept after the element goes, until it is installed no more.
    retainPackResources(new Set([pack.sha256]));
    resources.release();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(deleted).toHaveLength(0);
    retainPackResources(new Set());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(deleted).toHaveLength(1);
    const again = packResources(pack);
    expect(again).not.toBe(resources);
    await again.ready;
    again.dispose();
  });

  it('keeps what an export prepared until it is released', async () => {
    stubPage();
    vi.useFakeTimers();
    retainPackResources(new Set());
    const pack = { ...PACK, sha256: 'd'.repeat(64) } as InstalledStylePack;
    const prepared = await preparePacks([pack]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(deleted).toHaveLength(0);
    expect(prepared.missing).toContain('test:score.fonts: images/frame.png');
    expect(prepared.missing).toContain('Install the pack again');
    prepared.release();
    prepared.release();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(deleted).toHaveLength(1);
  });

  it('reads the files of a built-in style from the application, and tells when they are missing', async () => {
    stubPage();
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve({ ok: false, status: 404 });
    });
    const manifest = {
      id: 'builtin:character.made-up',
      type: 'character',
      assets: { face: { file: 'images/face.png' } },
    };
    const source = { sha256: null, manifest } as unknown as PackSource;
    const prepared = await preparePacks([source]);
    expect(asked).toEqual(['ord://builtin/styles/character.made-up/images/face.png']);
    expect(prepared.missing).toContain('builtin:character.made-up: images/face.png');
    expect(prepared.missing).toContain('Install the application again');
    prepared.release();
  });
});

describe('the part of a picture that is kept', () => {
  const size = { width: 100, height: 60 };
  it('has one transparent pixel more on each side, inside the picture', () => {
    const bounds = { x: 10, y: 0, width: 20, height: 60 };
    expect(keptPart(bounds, size, 1)).toEqual({ x: 9, y: 0, width: 22, height: 60 });
  });
  it('starts and ends in steps when smaller copies are made, a step further out', () => {
    const bounds = { x: 37, y: 20, width: 10, height: 30 };
    expect(keptPart(bounds, size, 16)).toEqual({ x: 16, y: 0, width: 48, height: 60 });
  });
});
