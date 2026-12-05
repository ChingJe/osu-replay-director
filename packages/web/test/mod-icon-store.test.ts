/**
 * The store of the mod icons of the skins: only the pictures of the mods are fetched, a skin's
 * transparent edges are trimmed away, a skin with no icon gives none, and only a bounded number
 * of skins is held.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Texture } from 'pixi.js';
import { fileIndexKey, modIconRef } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { ModIconStore, loadModIcons } from '../src/render/media/mod-icon-store.ts';
import type { DecodedIcon, ModIconIo } from '../src/render/media/mod-icon-store.ts';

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
  return { rgba, width, height, crop: async () => new Texture() };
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
      return pictures[name] === undefined ? null : new TextEncoder().encode(name);
    },
    decode: async (bytes) => {
      const found = pictures[new TextDecoder().decode(bytes)];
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
