import { beforeEach, expect, it, vi } from 'vitest';
import type { SkinTextures } from '../src/render/skin-textures.ts';

const made = vi.hoisted(() => ({ loads: 0, destroyed: 0, fails: false }));
vi.mock('../src/render/skin-textures.ts', () => {
  const load = async (): Promise<Pick<SkinTextures, 'bytes' | 'destroy'>> => {
    made.loads++;
    if (made.fails) throw new Error('No such skin.');
    return { bytes: 10, destroy: () => made.destroyed++ };
  };
  return { loadSkinTextures: load, loadHudSkinTextures: load };
});

const { SkinLoans } = await import('../src/render/skin-loans.ts');

const ONE = { skinId: 'stable:One', ignoreBeatmapSkin: false, ignoreBeatmapColours: false };
const SKIN = {} as never;

beforeEach(() => Object.assign(made, { loads: 0, destroyed: 0, fails: false }));

it('loads a set once for those that ask at the same time, and keeps it for the last of them', async () => {
  const loans = new SkinLoans();
  const [a, b] = await Promise.all([
    loans.borrow(ONE, SKIN, 'whole'),
    loans.borrow(ONE, SKIN, 'whole'),
  ]);
  expect([made.loads, loans.size, loans.bytes]).toEqual([1, 1, 10]);
  a.destroy();
  a.destroy();
  expect([made.destroyed, loans.bytes]).toEqual([0, 10]);
  b.destroy();
  expect([made.destroyed, loans.size, loans.bytes]).toEqual([1, 0, 0]);
  await loans.borrow(ONE, SKIN, 'whole');
  expect(made.loads).toBe(2);
});

it('keeps apart the images of other skins and those of the HUD alone', async () => {
  const loans = new SkinLoans();
  await loans.borrow(ONE, SKIN, 'whole');
  await loans.borrow(ONE, SKIN, 'hud');
  await loans.borrow({ ...ONE, skinId: 'stable:Two' }, SKIN, 'whole');
  expect([made.loads, loans.size]).toEqual([3, 3]);
});

it('loads again a set that failed to load', async () => {
  const loans = new SkinLoans();
  made.fails = true;
  await expect(loans.borrow(ONE, SKIN, 'whole')).rejects.toThrow('No such skin.');
  expect(loans.size).toBe(0);
  made.fails = false;
  expect((await loans.borrow(ONE, SKIN, 'whole')).bytes).toBe(10);
});
