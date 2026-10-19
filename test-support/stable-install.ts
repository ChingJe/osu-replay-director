/**
 * A small fake osu! stable installation in a folder, for tests: Songs (with
 * an `osu!.db` that does not match the folders exactly, as after stable ran
 * without exiting), Skins, `Data/r` and `Replays`.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { osrFile } from './osr.ts';
import { osuDbFile } from './osu-db.ts';
import type { OsuDbEntry } from './osu-db.ts';
import { sampleOsuFile } from './osu-file.ts';

function md5(text: string): string {
  return createHash('md5').update(text).digest('hex');
}

async function put(file: string, content: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

/** What the fake installation holds, for the tests' expectations. */
export interface FakeStableInstall {
  root: string;
  /** MD5 of each osu!standard `.osu` file, by a short name. */
  md5: { alpha: string; betaEasy: string; gamma: string };
  /** The folders of Songs. */
  folders: {
    /** Listed in `osu!.db` in another case. */
    alpha: string;
    /** Listed in `osu!.db`, with a taiko difficulty next to the osu!standard one. */
    beta: string;
    /** Not in `osu!.db` (added while stable ran). */
    gamma: string;
    /** `.osu` only in a sub-folder. */
    nested: string;
    /** Only a taiko difficulty, not in `osu!.db`. */
    taikoOnly: string;
  };
  /** A folder `osu!.db` lists that is not in Songs (deleted). */
  deletedFolder: string;
  /** The bytes of the osu!standard replays: in `Data/r` (one also in `Replays`), and only in `Replays`. */
  replays: { alpha: Uint8Array; beta: Uint8Array; exported: Uint8Array };
}

/** The `osu!.db` entry of a difficulty. */
function entry(folder: string, osuFile: string, text: string, extra: OsuDbEntry = {}): OsuDbEntry {
  return {
    folder,
    osuFile,
    md5: md5(text),
    artist: 'Test Artist',
    title: 'Test Song',
    creator: 'Test Mapper',
    ...extra,
  };
}

/** Writes the fake installation into the empty folder `root`. */
export async function makeFakeStableInstall(root: string): Promise<FakeStableInstall> {
  const folders = {
    alpha: '1 Test Artist - Alpha',
    beta: '2 Test Artist - Beta',
    gamma: '3 New Artist - Gamma',
    nested: '4 Nested',
    taikoOnly: '5 Taiko Only',
  };
  const deletedFolder = '9 Gone - Deleted';
  const songs = path.join(root, 'Songs');

  const alpha = sampleOsuFile({ title: 'Alpha', version: 'Insane', audio: 'Audio.mp3' });
  const betaEasy = sampleOsuFile({ title: 'Beta', version: 'Easy' });
  const betaTaiko = sampleOsuFile({ title: 'Beta', version: 'Taiko', mode: 1 });
  const gamma = sampleOsuFile({ title: 'Gamma', version: 'Hard' });
  const taiko = sampleOsuFile({ title: 'Drums', version: 'Oni', mode: 1 });
  await put(path.join(songs, folders.alpha, 'alpha.osu'), alpha);
  await put(path.join(songs, folders.alpha, 'audio.mp3'), 'audio');
  await put(path.join(songs, folders.beta, 'beta easy.osu'), betaEasy);
  await put(path.join(songs, folders.beta, 'beta taiko.osu'), betaTaiko);
  await put(path.join(songs, folders.gamma, 'gamma.osu'), gamma);
  await put(path.join(songs, folders.gamma, 'audio.mp3'), 'audio');
  await put(path.join(songs, folders.nested, 'inner', 'nested.osu'), sampleOsuFile());
  await put(path.join(songs, folders.taikoOnly, 'drums.osu'), taiko);

  await put(
    path.join(root, 'osu!.db'),
    osuDbFile({
      entries: [
        entry(folders.alpha.toLowerCase(), 'alpha.osu', alpha, {
          title: 'Alpha',
          version: 'Insane',
          audio: 'Audio.mp3',
          difficulty: [9, 4, 5, 8],
          totalTimeMs: 4000,
          objects: [2, 1, 1],
          previewTime: 1500,
        }),
        entry(folders.beta, 'beta easy.osu', betaEasy, { title: 'Beta', version: 'Easy' }),
        entry(folders.beta, 'beta taiko.osu', betaTaiko, { title: 'Beta', mode: 1 }),
        entry(deletedFolder, 'gone.osu', 'gone', { title: 'Gone' }),
      ],
    }),
  );

  await put(
    path.join(root, 'Skins', 'Clean Skin', 'skin.ini'),
    '[General]\nName: Clean\nAuthor: Me\n',
  );
  await put(path.join(root, 'Skins', 'Clean Skin', 'hitcircle.png'), 'png');
  await put(path.join(root, 'Skins', 'No Ini', 'cursor.png'), 'png');
  await put(path.join(root, 'Skins', 'Upper', 'SKIN.INI'), '[General]\nName: Shouting\n');
  await put(path.join(root, 'Skins', 'packed.osk'), 'not a folder');

  const replays = {
    alpha: osrFile({ beatmapMd5: md5(alpha), timestamp: Date.UTC(2026, 0, 1), score: 1 }),
    beta: osrFile({ beatmapMd5: md5(betaEasy), timestamp: Date.UTC(2026, 0, 2), score: 2 }),
    exported: osrFile({ beatmapMd5: md5(alpha), timestamp: Date.UTC(2026, 0, 3), score: 3 }),
  };
  const dataR = path.join(root, 'Data', 'r');
  await put(path.join(dataR, `${md5(alpha)}-1.osr`), replays.alpha);
  await put(path.join(dataR, `${md5(betaEasy)}-2.osr`), replays.beta);
  await put(path.join(dataR, `${md5(betaTaiko)}-3.osr`), osrFile({ mode: 1 }));
  await put(path.join(dataR, `${md5(betaEasy)}-2.osg`), 'unknown');
  await put(path.join(root, 'Replays', 'copy of alpha.osr'), replays.alpha);
  await put(path.join(root, 'Replays', 'exported.OSR'), replays.exported);

  return {
    root,
    md5: { alpha: md5(alpha), betaEasy: md5(betaEasy), gamma: md5(gamma) },
    folders,
    deletedFolder,
    replays,
  };
}

/**
 * Every file and folder below `dir` with its size, modification time and (for
 * files) content hash, to check that something only read the folder.
 */
export async function snapshotTree(dir: string): Promise<Record<string, string>> {
  const snapshot: Record<string, string> = {};
  for (const relative of (await readdir(dir, { recursive: true })).sort()) {
    const file = path.join(dir, relative);
    const info = await stat(file);
    const hash = info.isFile()
      ? createHash('sha256')
          .update(await readFile(file))
          .digest('hex')
      : 'dir';
    snapshot[relative.split(path.sep).join('/')] = `${info.size} ${info.mtimeMs} ${hash}`;
  }
  return snapshot;
}
