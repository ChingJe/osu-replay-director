// Imports real beatmap sets and skins from the local test data folder (see
// test-support/local-data.ts). Any `.osz` and `.osk` there will do, so only
// properties that hold for every valid file are checked.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithLocalData, findLocalFile } from '../../../test-support/local-data.ts';
import type { LibraryService } from '../src/index.ts';
import { listTree, makeTempRoot, openTestLibrary, removeTempRoot } from './helpers.ts';

const LOCAL_OSZ = findLocalFile('.osz');
const LOCAL_OSK = findLocalFile('.osk');

describeWithLocalData(
  'import of real files',
  [LOCAL_OSZ, LOCAL_OSK],
  'an .osz and an .osk file',
  () => {
    let tempRoot: string;
    let dataDir: string;
    let library: LibraryService;
    let setId: string;
    let skinId: string;

    beforeAll(async () => {
      tempRoot = await makeTempRoot();
      dataDir = path.join(tempRoot, 'data');
      library = (await openTestLibrary(dataDir)).library;
      const results = await library.importPaths([LOCAL_OSZ!, LOCAL_OSK!]);
      expect(results).toMatchObject([
        { path: LOCAL_OSZ, ok: true, type: 'beatmapset' },
        { path: LOCAL_OSK, ok: true, type: 'skin' },
      ]);
      setId = results[0]!.ok ? results[0]!.id : '';
      skinId = results[1]!.ok ? results[1]!.id : '';
    }, 120_000);

    afterAll(async () => {
      await removeTempRoot(tempRoot);
    });

    it('lists the set with consistent osu!standard difficulties', async () => {
      const [set] = await library.listBeatmapSets();
      expect(set!.id).toBe(setId);
      expect(set!.difficulties.length).toBeGreaterThan(0);
      const manifest = await library.beatmapSetManifest(setId);
      for (const difficulty of set!.difficulties) {
        expect(manifest.files[difficulty.filename.toLowerCase()]).toBe(difficulty.filename);
        expect(difficulty.objectCount).toBeGreaterThan(0);
        expect(difficulty.lengthMs).toBeGreaterThan(0);
        expect(difficulty.audio).not.toBeNull();
        expect(manifest.files[difficulty.audio!.toLowerCase()]).toBe(difficulty.audio);
        if (difficulty.background !== null)
          expect(manifest.files[difficulty.background.toLowerCase()]).toBe(difficulty.background);
      }
    });

    it('stores data without junk, archives or leftovers', async () => {
      expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
      const all = await listTree(dataDir);
      expect(all.filter((name) => /\.(osz|osk|zip|psd|db|osb)$/i.test(name))).toEqual([]);
      expect(all.filter((name) => name.endsWith('.json'))).toEqual([`songs/${setId}/meta.json`]);
    });

    it('builds a lower-cased skin manifest', async () => {
      const manifest = await library.skinManifest(skinId);
      expect(Object.keys(manifest.files).length).toBeGreaterThan(0);
      for (const [key, actual] of Object.entries(manifest.files)) {
        expect(key).toBe(actual.toLowerCase());
        expect(key).not.toContain('\\');
      }
      expect((await library.listSkins()).map((skin) => skin.id)).toEqual([skinId]);
    });

    it('gives the same answers after a restart', async () => {
      const restarted = (await openTestLibrary(dataDir)).library;
      expect(await restarted.listBeatmapSets()).toEqual(await library.listBeatmapSets());
      expect(await restarted.listSkins()).toEqual(await library.listSkins());
      expect(await restarted.skinManifest(skinId)).toEqual(await library.skinManifest(skinId));
    });
  },
);
