/**
 * Reading the installed style packs into the page: the render window runs jobs with the packs
 * each carries (which replaces the page's list), so reading the list again before the next job
 * is made must bring the installed packs back, and it asks for nothing but the list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateStylePack } from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import { refreshStylePacks } from '../src/project/pack-list.ts';
import {
  currentStyles,
  installedPacks,
  installedPacksUnread,
  setInstalledPacks,
} from '../src/render/pack/installed-packs.ts';

const calls: string[] = [];
let installed: InstalledStylePack[] = [];
let failing = false;
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string) => {
    calls.push(channel);
    return failing ? Promise.reject(new Error('no answer')) : Promise.resolve(installed);
  },
}));

/** A combo pack named `name`, as the main process lists it. */
function packNamed(name: string, sha: string): InstalledStylePack {
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id: `example:combo.${name}`,
      type: 'combo',
      name,
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box: { width: 260, height: 100, resize: 'scale' },
      place: { x: 24, y: 960 },
      root: [{ type: 'rect', id: 'fill', width: 260, height: 100, fill: '#ffffff' }],
    },
    ['style.json'],
  );
  if (!checked.ok) throw new Error(`The test pack is not valid: ${JSON.stringify(checked.errors)}`);
  return { sha256: sha.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs };
}

beforeEach(() => {
  calls.length = 0;
  failing = false;
  installed = [];
  setInstalledPacks([]);
});
afterEach(() => setInstalledPacks([]));

describe('refreshStylePacks', () => {
  it('puts the installed packs in the page, over those of a job that ran', async () => {
    const mine = packNamed('mine', 'a');
    const theirs = packNamed('theirs', 'b');
    installed = [mine];
    // A job the window ran leaves its own packs in the page.
    setInstalledPacks([theirs]);
    await refreshStylePacks();
    expect(installedPacks().map((pack) => pack.manifest.id)).toEqual([mine.manifest.id]);
    expect(currentStyles().get(mine.manifest.id)).toBeDefined();
    expect(currentStyles().get(theirs.manifest.id)).toBeUndefined();
    // And again for the next job: what is installed then is what is read.
    installed = [mine, theirs];
    setInstalledPacks([theirs]);
    await refreshStylePacks();
    expect(installedPacks().map((pack) => pack.manifest.id)).toEqual([
      mine.manifest.id,
      theirs.manifest.id,
    ]);
  });

  it('asks for the list and nothing else', async () => {
    await refreshStylePacks();
    expect(calls).toEqual(['stylePacks.list']);
  });

  it('rejects when the list cannot be read, leaving the page’s list as it was', async () => {
    const mine = packNamed('mine', 'a');
    setInstalledPacks([mine]);
    failing = true;
    await expect(refreshStylePacks()).rejects.toThrow('no answer');
    expect(installedPacks()).toEqual([mine]);
    expect(installedPacksUnread()).toBe(true);
    failing = false;
    await refreshStylePacks();
    expect(installedPacksUnread()).toBe(false);
  });
});
