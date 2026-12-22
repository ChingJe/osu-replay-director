/**
 * The names of the library's skins that the `{skin}` of a text writes: one map kept up to date
 * when the library announces its skins changed, and kept as it was when the list cannot be had.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  skins: [] as { id: string; name: string }[],
  fail: false,
  announce: null as ((kinds: string[]) => void) | null,
}));

vi.mock('../src/ipc.ts', () => ({
  call: async () => {
    if (hoisted.fail) throw new Error('no list');
    return hoisted.skins;
  },
  onLibraryChanged: (_ord: unknown, listener: (kinds: string[]) => void) => {
    hoisted.announce = listener;
    return () => {};
  },
}));

import { skinNames, skinNotLoaded } from '../src/library/skin-name.ts';
import { takeAbsentSkins } from '../src/skin/absent-skins.ts';

beforeEach(() => {
  // A bridge that can listen: the names listen to the library only once there is one.
  vi.stubGlobal('window', { ord: { on: () => () => {} } });
  hoisted.fail = false;
});

describe('the names of the skins', () => {
  it('are what a skin that could not be loaded is told by, never its id', async () => {
    hoisted.skins = [{ id: 'imported:blue', name: 'Blue circles' }];
    await skinNames();
    expect(skinNotLoaded('imported:blue', 'its plays are drawn in another skin')).toBe(
      'The skin “Blue circles” could not be loaded; its plays are drawn in another skin.',
    );
    expect(skinNotLoaded('imported:gone', 'its plays are drawn in another skin')).toBe(
      'A skin of this video could not be loaded; its plays are drawn in another skin.',
    );
  });

  it('list the library’s skins by id, and take a skin imported later when the library says so', async () => {
    hoisted.skins = [{ id: 'a', name: 'Name A' }];
    const names = await skinNames();
    expect(names.get('a')).toBe('Name A');
    expect(names.get('b')).toBeUndefined();
    hoisted.skins = [
      { id: 'a', name: 'Name A' },
      { id: 'b', name: 'Name B' },
    ];
    // Other lists changing says nothing of the skins.
    hoisted.announce!(['songs']);
    await Promise.resolve();
    expect(names.get('b')).toBeUndefined();
    hoisted.announce!(['skins']);
    await vi.waitFor(() => expect(names.get('b')).toBe('Name B'));
    // The map is the same one the playback holds.
    expect(await skinNames()).toBe(names);
  });

  it('keep what was known when the list cannot be had', async () => {
    hoisted.skins = [{ id: 'a', name: 'Name A' }];
    await skinNames();
    hoisted.fail = true;
    expect((await skinNames()).get('a')).toBe('Name A');
  });

  it('write the default skin’s name for one the project keeps that cannot be read, as its export does', async () => {
    hoisted.skins = [{ id: 'builtin:clean', name: 'Clean' }];
    takeAbsentSkins(new Map([['stable:Far', { state: 'away', name: 'Far', reason: 'off' }]]));
    expect((await skinNames()).get('stable:Far')).toBe('the default skin');
    takeAbsentSkins(new Map([['stable:Far', { state: 'here', name: 'Far' }]]));
    expect((await skinNames()).get('stable:Far')).toBeUndefined();
  });
});
