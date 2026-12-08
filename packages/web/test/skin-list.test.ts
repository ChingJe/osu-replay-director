/**
 * The skins the panel's pickers start from: none before the library has answered, then the last
 * answer, so that a picker drawn again lists what the one it replaces listed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkinInfo } from '@ord/core';

const library = vi.hoisted(() => ({ skins: [] as SkinInfo[] }));
vi.mock('../src/ipc.ts', () => ({ call: () => Promise.resolve(library.skins) }));

beforeEach(() => vi.resetModules());

const skin = (id: string): SkinInfo =>
  ({ id, name: id, builtin: false, readOnly: false }) as SkinInfo;

describe('the skins a picker starts from', () => {
  it('are none until the library has answered, then what it last said', async () => {
    const { knownSkins, listSkins } = await import('../src/studio/panel/skin-list.ts');
    expect(knownSkins()).toEqual([]);
    library.skins = [skin('a'), skin('b')];
    expect(await listSkins()).toEqual(library.skins);
    expect(knownSkins()).toEqual(library.skins);
    library.skins = [skin('c')];
    expect(knownSkins()).toHaveLength(2);
    await listSkins();
    expect(knownSkins()).toEqual([skin('c')]);
  });
});
