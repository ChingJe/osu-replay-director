/**
 * Projects of plays from the user's real osu! installations (read only), taken to another
 * computer: the replay file of a stable play and of a lazer play, and the beatmap set, are read
 * from where those installations keep them, written to a project file, and imported by
 * services with nothing else; the replay arrives as the same file (the hash in its id is the
 * file's) and the beatmap by its MD5.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newProjectId } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { describeRealDataWithHelper, helperExecutable } from '../../../test-support/helper.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices } from '../src/app-services.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
const started: AppServices[] = [];

async function start(name: string, osu: { stable: string; lazer: string } | null) {
  const base = path.join(root, name);
  await mkdir(path.join(base, 'builtin', 'clean'), { recursive: true });
  await writeFile(path.join(base, 'builtin', 'clean', 'skin.ini'), '[General]\nName: Clean\n');
  const none = path.join(base, 'no-osu');
  Object.assign(process.env, {
    ORD_STABLE_PATH: osu?.stable ?? none,
    ORD_LAZER_PATH: osu?.lazer ?? none,
  });
  const services = await createAppServices({
    dataDir: path.join(base, 'library'),
    cacheDir: path.join(base, 'cache'),
    settingsDir: path.join(base, 'settings'),
    helperExecutable: helperExecutable(),
    builtinSkins: path.join(base, 'builtin'),
    pathOverrides: true,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: {
      available: false,
      keychainName: 'none',
      encrypt: () => Buffer.alloc(0),
      decrypt: () => '',
    },
    defaultVideoFolder: path.join(base, 'Videos'),
    fetch: async () => {
      throw new Error('No network in tests.');
    },
    emit: () => {},
    log: { info: () => {}, warn: () => {}, error: () => {} },
  });
  started.push(services);
  return services;
}

afterAll(async () => {
  for (const services of started) await services.close();
  if (root) await removeTempRoot(root);
});

describeWithLocalData(
  'projects of real plays, taken to another computer',
  [LOCAL_FILES.stableInstall, LOCAL_FILES.lazerInstall],
  () => {
    describeRealDataWithHelper('with the real helper', () => {
      let source: AppServices;
      beforeAll(async () => {
        root = await makeTempRoot();
        source = await start('source', {
          stable: localPath(LOCAL_FILES.stableInstall),
          lazer: localPath(LOCAL_FILES.lazerInstall),
        });
        source.start({ libraryPerformance: false });
        await source.local.idle();
      }, 600_000);

      for (const origin of ['stable', 'lazer'] as const) {
        it(`takes a ${origin} play: its replay file and its beatmap set`, async () => {
          const sets = await source.library.listBeatmapSets();
          const replays = await source.library.listReplays();
          // The first replay of this source whose beatmap is listed in the same source.
          const found = replays.find((replay: ReplayInfo) => {
            if (!replay.id.startsWith(`${origin}:`) || replay.beatmapMd5 === null) return false;
            return sets.some(
              (set) =>
                set.id.startsWith(`${origin}:`) &&
                set.difficulties.some((difficulty) => difficulty.md5 === replay.beatmapMd5),
            );
          });
          expect(found, `a ${origin} replay with its beatmap`).toBeDefined();
          const hash = found!.id.slice(found!.id.indexOf(':') + 1);
          const id = newProjectId();
          await source.projects.save(
            id,
            {
              name: 'Real play',
              plays: [{ kind: 'replay', hash }],
              title: 'Real play',
              subtitle: `Replay by ${found!.playerName}`,
              beatmapMd5: found!.beatmapMd5,
              durationMs: 60_000,
              mediaCount: 0,
              createdAt: 1_700_000_000_000,
            },
            { real: origin },
            true,
          );
          const file = path.join(root, `${origin}.ordproject`);
          const result = await source.projects.exportFile(
            id,
            { assets: [], replay: true, beatmapSet: true },
            file,
          );
          expect(result).toMatchObject({ replay: true, beatmapSet: true, notices: [] });

          const target = await start(`target-${origin}`, null);
          const preview = await target.projects.previewImport(file);
          expect(preview).toMatchObject({ replay: 'included', beatmap: 'included' });
          const imported = await target.projects.import(file, preview.sha256);
          expect(imported).toMatchObject({ name: 'Real play', beatmap: 'in-library', notices: [] });
          // The same replay file: the hash in the id is the file's.
          const [arrived] = await target.library.listReplays();
          expect(arrived!.id).toBe(`imported:${hash}`);
          const arrivedSet = (await target.library.listBeatmapSets()).find((set) =>
            set.difficulties.some((difficulty) => difficulty.md5 === found!.beatmapMd5),
          );
          expect(arrivedSet).toBeDefined();
          expect(await target.projects.get(imported.id)).toMatchObject({
            status: 'ok',
            project: { real: origin },
          });
        }, 600_000);
      }
    });
  },
);
