// The skin elements real beatmap sets ship in their folders, found through the file indexes the
// library serves for stable (the set's folder) and lazer (the set's files, stored by hash):
// each element the manifest lists is served from the beatmap by the beatmap-folder rules, with
// the frames counted from the folder listing, and both installations agree.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BEATMAP_FOLDER_RULES, findSkinAnimationFiles, findSkinImageFile } from '@ord/core';
import type { FileIndex } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { HelperClient } from '../src/helper/client.ts';
import { LazerIndex, readLazerIndexFile } from '../src/installs/lazer/lazer-index.ts';
import { readLazerRealm } from '../src/installs/lazer/read-realm.ts';
import { buildFileIndex } from '../src/library/file-index.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

interface SkinSet {
  stableFolder: string;
  md5: string;
  images: string[];
  animations: Record<string, { separator: '-' | ''; frames: number }>;
  absent: string[];
}

/** What a folder serves of the set's elements, file names left out (they differ in case). */
function served(files: FileIndex, set: SkinSet): Record<string, number | null> {
  const result: Record<string, number | null> = {};
  for (const name of [...set.images, ...set.absent]) {
    result[name] = findSkinImageFile(files, name, BEATMAP_FOLDER_RULES)?.scale ?? null;
  }
  for (const [name, { separator }] of Object.entries(set.animations)) {
    result[`${name}*`] = findSkinAnimationFiles(
      files,
      name,
      separator,
      BEATMAP_FOLDER_RULES,
    ).length;
  }
  return result;
}

/** What the manifest says the folder serves. */
function expected(set: SkinSet): Record<string, number | null> {
  return {
    ...Object.fromEntries(set.images.map((name) => [name, 1])),
    ...Object.fromEntries(set.absent.map((name) => [name, null])),
    ...Object.fromEntries(
      Object.entries(set.animations).map(([name, { frames }]) => [`${name}*`, frames]),
    ),
  };
}

describeWithLocalData(
  "the skin elements of real beatmap sets' folders",
  [LOCAL_FILES.beatmapSkinsManifest, LOCAL_FILES.stableInstall, LOCAL_FILES.lazerInstall],
  () => {
    let sets: SkinSet[];

    beforeAll(async () => {
      const manifest = JSON.parse(
        await readFile(localPath(LOCAL_FILES.beatmapSkinsManifest), 'utf8'),
      ) as { sets: SkinSet[] };
      sets = manifest.sets;
    });

    it('are served from the stable Songs folder', async () => {
      expect(sets.length).toBeGreaterThan(0);
      const songs = path.join(localPath(LOCAL_FILES.stableInstall), 'Songs');
      for (const set of sets) {
        // The index the stable source serves a set's files from.
        const files = await buildFileIndex(path.join(songs, set.stableFolder));
        expect(served(files, set), set.md5).toEqual(expected(set));
      }
    });

    describeRealDataWithHelper('in lazer, read by the helper', () => {
      let root: string;
      let index: LazerIndex;

      beforeAll(async () => {
        root = await makeTempRoot();
        const lazer = localPath(LOCAL_FILES.lazerInstall);
        const cacheDir = path.join(root, 'cache');
        const client = new HelperClient({ executable: helperExecutable(), cacheDir });
        try {
          const read = await readLazerRealm({ client, lazerDir: lazer, cacheDir });
          if (read.status !== 'ok') throw new Error(`read failed: ${JSON.stringify(read)}`);
          index = new LazerIndex(lazer, await readLazerIndexFile(read.indexPath), new Map());
        } finally {
          await client.close();
        }
      }, 300_000);

      afterAll(async () => {
        await removeTempRoot(root);
      });

      it('are served from the files lazer stores for the set', () => {
        const listed = index.listBeatmapSets();
        for (const set of sets) {
          const found = listed.find((item) =>
            item.difficulties.some((difficulty) => difficulty.md5 === set.md5),
          );
          expect(found, set.md5).toBeDefined();
          const files = index.beatmapSetFiles(found!.id.slice('lazer:'.length));
          expect(served(files!, set), set.md5).toEqual(expected(set));
        }
      });
    });
  },
);
