/**
 * The store of the mod icons of the skins: only the pictures of the mods are fetched, a skin's
 * transparent edges are trimmed away, a skin with no icon gives none, and only a bounded number
 * of skins is held.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Texture } from 'pixi.js';
import { fileIndexKey, modIconRef } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { ModIconStore, loadModIcons } from '../src/render/media/mod-icon-store.ts';
import type { DecodedIcon, ModIconIo } from '../src/render/media/mod-icon-store.ts';
import { solidPng, statingSize } from '../../../test-support/images.ts';

function indexOf(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [fileIndexKey(name), name]));
}

function manifestOf(id: string, names: readonly string[]): SkinManifest {
  return { id, name: id, files: indexOf(names), ini: {} } as unknown as SkinManifest;
}

/** A picture of `width`×`height` that is opaque only inside `box`. */
function picture(
  width: number,
  height: number,
  box: { x: number; y: number; width: number; height: number } | null,
): DecodedIcon {
  const rgba = new Uint8ClampedArray(width * height * 4);
  if (box !== null) {
    for (let y = box.y; y < box.y + box.height; y++) {
      for (let x = box.x; x < box.x + box.width; x++) rgba[(y * width + x) * 4 + 3] = 255;
    }
  }
  return { rgba, width, height, crop: async () => new Texture(), discard: () => {} };
}

/** An io whose files are the pictures by name; it records what was fetched. */
function fakeIo(
  manifests: Record<string, SkinManifest>,
  pictures: Record<string, DecodedIcon>,
): { io: ModIconIo; fetched: string[] } {
  const fetched: string[] = [];
  const io: ModIconIo = {
    manifest: async (id) => {
      const manifest = manifests[id];
      if (manifest === undefined) throw new Error('no such skin');
      return manifest;
    },
    fetch: async (url) => {
      fetched.push(url);
      const name = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
      if (pictures[name] === undefined) throw new Error('no such file');
      return new Blob([name]);
    },
    decode: async (blob) => {
      const found = pictures[await blob.text()];
      if (found === undefined) throw new Error('unreadable');
      return found;
    },
  };
  return { io, fetched };
}

describe('loadModIcons', () => {
  it('fetches only the files of the mod icons, nothing else of the skin', async () => {
    const manifest = manifestOf('imported:a', [
      'selection-mod-hidden@2x.png',
      'selection-mod-hidden.png',
      'hitcircle.png',
      'cursor.png',
      'default-0.png',
      'skin.ini',
      'selection-mod-hardrock.png',
    ]);
    const { io, fetched } = fakeIo(
      { 'imported:a': manifest },
      {
        'selection-mod-hidden@2x.png': picture(10, 10, { x: 0, y: 0, width: 10, height: 10 }),
        'selection-mod-hardrock.png': picture(10, 10, { x: 0, y: 0, width: 10, height: 10 }),
      },
    );
    const icons = await loadModIcons(manifest, io);
    expect([...icons.keys()].sort()).toEqual(['HD', 'HR']);
    expect(fetched).toHaveLength(2);
    expect(fetched.every((url) => url.includes('selection-mod-'))).toBe(true);
    // The @2x file is the one read for a mod that has both.
    expect(fetched.some((url) => url.includes('hidden%402x') || url.includes('hidden@2x'))).toBe(
      true,
    );
  });

  it('trims the transparent edges and takes the aspect of what is left', async () => {
    const manifest = manifestOf('imported:a', ['selection-mod-doubletime.png']);
    const { io } = fakeIo(
      { 'imported:a': manifest },
      {
        'selection-mod-doubletime.png': picture(100, 100, { x: 10, y: 40, width: 80, height: 20 }),
      },
    );
    const icons = await loadModIcons(manifest, io);
    expect(icons.get('DT')?.aspect).toBeCloseTo(2.1, 5);
  });

  it('gives a picture with nothing in it, or that cannot be read, no icon', async () => {
    const manifest = manifestOf('imported:a', [
      'selection-mod-easy.png',
      'selection-mod-nofail.png',
      'selection-mod-flashlight.png',
    ]);
    const { io } = fakeIo(
      { 'imported:a': manifest },
      {
        'selection-mod-easy.png': picture(8, 8, null),
        'selection-mod-flashlight.png': picture(8, 8, { x: 1, y: 1, width: 4, height: 4 }),
      },
    );
    const icons = await loadModIcons(manifest, io);
    expect([...icons.keys()]).toEqual(['FL']);
  });

  it('finds no icon in any of the built-in skins', async () => {
    const root = join(__dirname, '..', '..', 'builtin-skin', 'skins');
    for (const name of readdirSync(root)) {
      const manifest = manifestOf(`imported:${name}`, readdirSync(join(root, name)));
      const { io, fetched } = fakeIo({ [manifest.id]: manifest }, {});
      expect((await loadModIcons(manifest, io)).size).toBe(0);
      expect(fetched).toEqual([]);
    }
  });
});

describe('the icons read from the files of a skin', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves out a picture past the limit of size', async () => {
    const files: Record<string, Uint8Array> = {
      'selection-mod-hidden.png': solidPng(4, 4, [1, 2, 3, 255]),
      'selection-mod-easy.png': statingSize(solidPng(4, 4, [1, 2, 3, 255]), 9000, 9000),
    };
    const manifest = manifestOf('imported:a', Object.keys(files));
    vi.stubGlobal('window', {
      ord: { invoke: async () => ({ ok: true, value: manifest }), on: () => () => {} },
    });
    vi.stubGlobal('fetch', async (url: string) => {
      const bytes = files[decodeURIComponent(url.slice(url.lastIndexOf('/') + 1))]!;
      return new Response(new Blob([Uint8Array.from(bytes)]));
    });
    const decode = vi.fn(async () => ({ width: 4, height: 4, close: () => {} }));
    vi.stubGlobal('createImageBitmap', decode);
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => ({
          drawImage: () => {},
          getImageData: () => ({ data: new Uint8ClampedArray(4 * 4 * 4).fill(255) }),
        });
      },
    );
    const icons = new ModIconStore();
    await icons.ready(['imported:a']);
    expect(icons.lookup('imported:a')('HD')).not.toBeNull();
    expect(icons.lookup('imported:a')('EZ')).toBeNull();
    // The picture and the part of it that is drawn, of the one icon taken.
    expect(decode).toHaveBeenCalledTimes(2);
  });
});

describe('ModIconStore', () => {
  const full = { x: 0, y: 0, width: 10, height: 10 };

  function store(limit = 8) {
    const manifests = {
      'imported:a': manifestOf('imported:a', ['selection-mod-hidden.png']),
      'imported:b': manifestOf('imported:b', ['hitcircle.png']),
      'imported:c': manifestOf('imported:c', ['selection-mod-hidden.png']),
    };
    const made = fakeIo(manifests, { 'selection-mod-hidden.png': picture(10, 10, full) });
    return { store: new ModIconStore(made.io, limit), ...made };
  }

  it('has no icon until the skin is loaded, then tells the listeners', async () => {
    const { store: icons } = store();
    let told = 0;
    icons.subscribe(() => told++);
    const lookup = icons.lookup('imported:a');
    expect(lookup('HD')).toBeNull();
    await icons.ready(['imported:a']);
    expect(told).toBe(1);
    expect(icons.lookup('imported:a')('HD')).toEqual({
      image: modIconRef('imported:a', 'HD'),
      aspect: 1,
    });
    expect(icons.picture(modIconRef('imported:a', 'HD'))?.texture).toBeInstanceOf(Texture);
  });

  it('gives a skin with no icon, a mod with none, and an unknown skin none', async () => {
    const { store: icons } = store();
    await icons.ready(['imported:a', 'imported:b', 'imported:gone']);
    expect(icons.lookup('imported:b')('HD')).toBeNull();
    expect(icons.hasIcons('imported:b')).toBe(false);
    expect(icons.hasIcons('imported:a')).toBe(true);
    expect(icons.lookup('imported:a')('EZ')).toBeNull();
    expect(icons.lookup('imported:gone')('HD')).toBeNull();
    expect(icons.hasIcons('imported:gone')).toBeNull();
    expect(icons.picture(modIconRef('imported:b', 'HD'))).toBeNull();
  });

  it('marks what a choice of skin has: text badges, loading, then some or none', async () => {
    const { store: icons } = store();
    expect(icons.mark(undefined)).toBe('text');
    expect(icons.mark(null)).toBe('text');
    expect(icons.mark('imported:a')).toBe('loading');
    await icons.ready(['imported:a', 'imported:b']);
    expect(icons.mark('imported:a')).toBe('some');
    expect(icons.mark('imported:b')).toBe('none');
  });

  it('holds a bounded number of skins, letting go of the one used longest ago', async () => {
    const { store: icons } = store(2);
    await icons.ready(['imported:a', 'imported:b']);
    icons.lookup('imported:a');
    await icons.ready(['imported:c']);
    expect(icons.skins()).toEqual(['imported:a', 'imported:c']);
  });

  it('keeps the trimmed pictures only: 18 icons of 220×220 take under 4 MB', async () => {
    const names = [
      'easy',
      'nofail',
      'halftime',
      'hardrock',
      'suddendeath',
      'perfect',
      'doubletime',
      'nightcore',
      'hidden',
      'flashlight',
      'relax',
      'relax2',
      'spunout',
      'autoplay',
      'cinema',
      'scorev2',
      'target',
      'touchdevice',
    ].map((name) => `selection-mod-${name}@2x.png`);
    const manifest = manifestOf('imported:big', names);
    const made = fakeIo(
      { 'imported:big': manifest },
      Object.fromEntries(
        names.map((name) => [name, picture(300, 300, { x: 40, y: 40, width: 220, height: 220 })]),
      ),
    );
    const icons = new ModIconStore(made.io);
    await icons.ready(['imported:big']);
    expect(made.fetched).toHaveLength(18);
    expect(icons.bytesOf('imported:big')).toBe(18 * 220 * 220 * 4);
    expect(icons.bytesOf('imported:big')).toBeLessThan(4 * 1024 * 1024);
  });

  it('loads a skin once however often it is asked for', async () => {
    const { store: icons, fetched } = store();
    icons.lookup('imported:a');
    icons.lookup('imported:a');
    await icons.ready(['imported:a']);
    expect(fetched).toHaveLength(1);
  });
});

/** Lets the promises that are ready run (loads that are not held back by the test finish). */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 30; turn++) await Promise.resolve();
}

describe('ModIconStore with more skins than its bound', () => {
  const IDS = Array.from({ length: 12 }, (_, i) => `imported:s${i}`);
  const full = { x: 0, y: 0, width: 12, height: 8 };

  /** An io whose skins load when `finish(id)` is called, each a skin with the icon of HD. */
  function slowIo() {
    const gates = new Map<string, () => void>();
    const manifests = new Map<string, number>();
    const textures: Texture[] = [];
    const made = fakeIo(
      Object.fromEntries(IDS.map((id) => [id, manifestOf(id, ['selection-mod-hidden.png'])])),
      {
        'selection-mod-hidden.png': {
          ...picture(12, 8, full),
          crop: async () => {
            const texture = new Texture();
            textures.push(texture);
            return texture;
          },
        },
      },
    );
    const io: ModIconIo = {
      ...made.io,
      manifest: async (id) => {
        manifests.set(id, (manifests.get(id) ?? 0) + 1);
        await new Promise<void>((resolve) => gates.set(id, resolve));
        return made.io.manifest(id);
      },
    };
    const finish = async (id: string): Promise<void> => {
      // The gate is set once the store has asked for the skin.
      await flush();
      gates.get(id)!();
      await flush();
    };
    return { io, finish, manifests, textures };
  }

  /** What each skin gives for HD once all are loaded, with the skins loaded in `order`. */
  async function drawnWith(order: readonly string[]): Promise<unknown[]> {
    const { io, finish } = slowIo();
    const store = new ModIconStore(io, 8);
    const releases = IDS.map((id) => store.hold(id));
    const ready = store.ready(IDS);
    for (const id of order) await finish(id);
    await ready;
    const drawn = IDS.map((id) => store.lookup(id)('HD'));
    expect(store.skins()).toHaveLength(12);
    for (const release of releases) release();
    return drawn;
  }

  it('keeps every skin an element draws from, and gives the same icons whatever loaded first', async () => {
    const forward = await drawnWith(IDS);
    const backward = await drawnWith([...IDS].reverse());
    const shuffled = await drawnWith(
      [...IDS].sort((a, b) => (a.length + a < b.length + b ? 1 : -1)),
    );
    expect(forward.every((icon) => icon !== null)).toBe(true);
    expect(backward).toEqual(forward);
    expect(shuffled).toEqual(forward);
  });

  it('does not load a skin again for each frame that asks for it', async () => {
    const { io, finish, manifests } = slowIo();
    const store = new ModIconStore(io, 8);
    for (const id of IDS) store.hold(id);
    const ready = store.ready(IDS);
    for (const id of IDS) await finish(id);
    await ready;
    for (let frame = 0; frame < 5; frame++) for (const id of IDS) store.lookup(id);
    expect([...manifests.values()].every((count) => count === 1)).toBe(true);
    expect(manifests.size).toBe(12);
  });

  it('lets go of the skins nothing draws from once there are more than the bound, oldest first', async () => {
    const { io, finish } = slowIo();
    const store = new ModIconStore(io, 8);
    const release = store.hold(IDS[0]!);
    for (const id of IDS.slice(1, 12)) store.lookup(id);
    for (const id of IDS) await finish(id);
    // The held skin stays; the unused ones are the latest eight at most.
    expect(store.skins()).toContain(IDS[0]);
    expect(store.skins().length).toBeLessThanOrEqual(8);
    expect(store.skins()).toContain(IDS[11]);
    release();
    expect(store.skins().length).toBeLessThanOrEqual(8);
  });

  it('destroys the textures of a skin let go of while it was loading', async () => {
    const { io, finish, textures } = slowIo();
    const store = new ModIconStore(io, 2);
    store.lookup(IDS[0]!);
    store.lookup(IDS[1]!);
    // The third skin takes the place of the first, which is still loading.
    store.lookup(IDS[2]!);
    expect(store.skins()).toEqual([IDS[1], IDS[2]]);
    await finish(IDS[0]!);
    await finish(IDS[1]!);
    await finish(IDS[2]!);
    await flush();
    expect(textures).toHaveLength(3);
    expect(textures.filter((texture) => texture.destroyed)).toHaveLength(1);
    expect(store.picture(modIconRef(IDS[0]!, 'HD'))).toBeNull();
    expect(store.picture(modIconRef(IDS[2]!, 'HD'))).not.toBeNull();
  });

  it('lets go of the picture of an icon that is all transparent', async () => {
    const manifest = manifestOf('imported:blank', ['selection-mod-hidden.png']);
    let discarded = 0;
    const { io } = fakeIo(
      { 'imported:blank': manifest },
      { 'selection-mod-hidden.png': { ...picture(8, 8, null), discard: () => discarded++ } },
    );
    expect((await loadModIcons(manifest, io)).size).toBe(0);
    expect(discarded).toBe(1);
  });
});

describe('a skin whose files were away', () => {
  it('is read again when it is back, for the elements that draw from it, and only when nothing came', async () => {
    const manifests: Record<string, SkinManifest> = {};
    const { io, fetched } = fakeIo(manifests, {
      'selection-mod-hidden.png': picture(4, 4, { x: 0, y: 0, width: 4, height: 4 }),
    });
    const store = new ModIconStore(io);
    store.hold('stable:Mine');
    await store.ready(['stable:Mine']);
    expect(store.hasIcons('stable:Mine')).toBeNull();
    manifests['stable:Mine'] = manifestOf('stable:Mine', ['selection-mod-hidden.png']);
    const heard: boolean[] = [];
    store.subscribe(() => heard.push(true));
    store.readAgain('stable:Mine');
    await store.ready(['stable:Mine']);
    expect(store.hasIcons('stable:Mine')).toBe(true);
    expect(heard).toEqual([true]);
    const read = fetched.length;
    store.readAgain('stable:Mine');
    await store.ready(['stable:Mine']);
    expect(fetched).toHaveLength(read);
  });
});
