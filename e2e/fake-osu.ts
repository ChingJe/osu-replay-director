// Playable fake osu! installations for the end-to-end tests of the local
// sources: a stable folder (osu!.db, Songs, Data/r) and a lazer data folder
// (files/ by hash) holding the synthetic beatmap, and the fake helper that
// "reads" the lazer folder by handing over its prepared index. Everything is
// made at test time; nothing here is a third-party asset.
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { md5Hex } from '../test-support/hashes.ts';
import { makeFakeLazerInstall } from '../test-support/lazer-install.ts';
import { osuDbFile } from '../test-support/osu-db.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticLazerReplayFile, syntheticReplayFile } from './synthetic-replay.ts';

const FAKE_HELPER = fileURLToPath(new URL('../test-support/fake-helper.mjs', import.meta.url));

/** The difficulty both installations have (the same file: listed once). */
export const SHARED_OSU = syntheticOsuFile('click.wav');
/** A difficulty only lazer has. */
const LAZER_OSU = syntheticOsuFile('click.wav', 'Lazer Only');
export const STABLE_FOLDER = '1 Synthetic Artist - Synthetic Song';
export const LAZER_SET = '0a7c4c5e-3b1f-4c55-9a51-00000000e2e1';
const LAZER_SHARED_SET = '0a7c4c5e-3b1f-4c55-9a51-00000000e2e2';

/** stable with the shared difficulty, `onlineOffsetMs` as the offset osu! has for it, and its replay. */
export async function makePlayableStable(root: string, onlineOffsetMs = 0): Promise<void> {
  const folder = path.join(root, 'Songs', STABLE_FOLDER);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'synthetic.osu'), SHARED_OSU);
  await writeFile(path.join(folder, 'click.wav'), clickTrackWav(8000));
  await writeFile(
    path.join(root, 'osu!.db'),
    osuDbFile({
      entries: [
        {
          folder: STABLE_FOLDER,
          osuFile: 'synthetic.osu',
          md5: md5Hex(SHARED_OSU),
          artist: 'Synthetic Artist',
          title: 'Synthetic Song',
          creator: 'Test Mapper',
          version: 'Auto Test',
          audio: 'click.wav',
          objects: [3, 1, 1],
          difficulty: [8, 4, 4, 6],
          totalTimeMs: 6500,
          onlineOffsetMs,
        },
      ],
    }),
  );
  const replays = path.join(root, 'Data', 'r');
  await mkdir(replays, { recursive: true });
  await writeFile(
    path.join(replays, `${md5Hex(SHARED_OSU)}-1.osr`),
    syntheticReplayFile(SHARED_OSU),
  );
}

/**
 * lazer with the shared set (and stable's replay of it, as lazer imports
 * them), a set of its own and a lazer replay of that. Returns the fake
 * helper's launcher, to name in `ORD_HELPER_PATH`.
 */
export async function makePlayableLazer(
  root: string,
  work: string,
  behaviour: Record<string, unknown> = {},
): Promise<string> {
  const wav = clickTrackWav(8000);
  const { indexText } = await makeFakeLazerInstall(root, {
    sets: [
      {
        id: LAZER_SET,
        files: { 'lazer only.osu': LAZER_OSU, 'click.wav': wav },
        beatmaps: [
          {
            osuFile: 'lazer only.osu',
            difficultyName: 'Lazer Only',
            title: 'Synthetic Song',
            artist: 'Synthetic Artist',
            creator: 'Test Mapper',
            audioFile: 'click.wav',
          },
        ],
      },
      {
        id: LAZER_SHARED_SET,
        files: { 'synthetic.osu': SHARED_OSU, 'click.wav': wav },
        beatmaps: [
          {
            osuFile: 'synthetic.osu',
            difficultyName: 'Auto Test',
            title: 'Synthetic Song',
            artist: 'Synthetic Artist',
            creator: 'Test Mapper',
            audioFile: 'click.wav',
          },
        ],
      },
    ],
    scores: [
      {
        id: 'e2e-lazer',
        replay: syntheticLazerReplayFile(LAZER_OSU, Date.UTC(2026, 5, 1)),
        beatmapMd5: md5Hex(LAZER_OSU),
      },
      { id: 'e2e-stable', replay: syntheticReplayFile(SHARED_OSU), beatmapMd5: md5Hex(SHARED_OSU) },
    ],
  });
  await mkdir(work, { recursive: true });
  const indexFile = path.join(work, 'lazer-index.ndjson');
  await writeFile(indexFile, indexText);
  // An executable that runs the fake helper with Node (POSIX only: a script with a shebang).
  const launcher = path.join(work, 'fake-ord-helper');
  const argument = JSON.stringify(JSON.stringify({ indexFile, ...behaviour }));
  await writeFile(
    launcher,
    `#!${process.execPath}\n` +
      `process.argv.splice(2, Infinity, ${argument});\n` +
      `import(${JSON.stringify(pathToFileURL(FAKE_HELPER).href)});\n`,
  );
  await chmod(launcher, 0o755);
  return launcher;
}
