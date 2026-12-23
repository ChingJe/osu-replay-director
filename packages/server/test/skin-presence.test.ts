import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SkinPresence } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeFakeLazerInstall } from '../../../test-support/lazer-install.ts';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { HelperClient } from '../src/helper/client.ts';
import { dataPaths, openLibrary } from '../src/index.ts';
import type { LibraryService } from '../src/index.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { writeLocalSourceSettings } from '../src/installs/settings.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { cachedLazerIndex, scanLazer } from '../src/installs/lazer/lazer-scan.ts';
import { until } from '../../../test-support/timing.ts';
import { autoStableFolder, makeTempRoot, removeTempRoot, settled } from './helpers.ts';

const FAKE_HELPER = fileURLToPath(
  new URL('../../../test-support/fake-helper.mjs', import.meta.url),
);
const LAZER_SKIN = '2a000000-0000-4000-8000-000000000002';
const OTHER_LAZER_SKIN = '2a000000-0000-4000-8000-000000000003';

/** A skin the folder read does not hold, of which it is not known where it was. */
const ELSEWHERE = { state: 'away', name: null, reason: 'elsewhere', folder: null };

let root: string;
let stable: string;
let lazer: string;
let dataDir: string;
let indexFile: string;
let opened: { sources: LocalSources; helper: HelperClient }[];

const registeredExe = () => path.join(root, 'registered', 'osu!', 'osu!.exe');

/** Two folders detection finds an installation in by itself, the one it prefers first. */
async function automaticFolders(): Promise<[string, string]> {
  const home = path.join(root, 'home');
  const usual = autoStableFolder(home);
  const folders: [string, string] =
    process.platform === 'win32'
      ? [path.dirname(registeredExe()), usual]
      : [usual, path.join(home, '.osu')];
  for (const folder of folders) await mkdir(path.dirname(folder), { recursive: true });
  return folders;
}

beforeEach(async () => {
  root = await makeTempRoot();
  stable = path.join(root, 'osu!');
  lazer = path.join(root, 'lazer');
  dataDir = path.join(root, 'library');
  indexFile = path.join(root, 'index.ndjson');
  await makeFakeStableInstall(stable);
  await mkdir(path.join(stable, 'Skins', 'Kept'));
  await writeLazer([LAZER_SKIN, OTHER_LAZER_SKIN]);
  for (const name of ['Own', 'Other', 'Kept']) {
    await mkdir(path.join(dataDir, 'skins', name), { recursive: true });
    await writeFile(path.join(dataDir, 'skins', name, 'cursor.png'), 'png');
  }
  await mkdir(path.join(root, 'settings'));
  await writeLocalSourceSettings(path.join(root, 'settings', 'local-sources.json'), {
    stable: { mode: 'manual', path: stable },
    lazer: { mode: 'manual', path: lazer },
  });
  opened = [];
});

afterEach(async () => {
  await Promise.all(
    opened.map(({ sources, helper }) => Promise.all([sources.close(), helper.close()])),
  );
  await removeTempRoot(root);
});

async function writeLazer(ids: string[], folder = lazer): Promise<void> {
  await rm(folder, { recursive: true, force: true });
  const { indexText } = await makeFakeLazerInstall(folder, {
    sets: [],
    skins: ids.map((id) => ({ id, name: `Lazer ${id.at(-1)}`, files: { 'cursor.png': id } })),
    scores: [],
  });
  await writeFile(indexFile, indexText);
}

/** One run of the application: its library over the made-up installations. */
async function run(): Promise<{
  library: LibraryService;
  sources: LocalSources;
  ask: (id: string) => Promise<SkinPresence>;
}> {
  const cacheDir = path.join(root, 'cache');
  const helper = new HelperClient({
    executable: process.execPath,
    args: [FAKE_HELPER, JSON.stringify({ indexFile, record: path.join(root, 'record') })],
    cacheDir: path.join(cacheDir, 'local', 'lazer'),
  });
  const sources = new LocalSources({
    settingsFile: path.join(root, 'settings', 'local-sources.json'),
    cacheDir,
    helper,
    host: {
      ...nodeDetectHost(),
      env: {},
      homedir: path.join(root, 'home'),
      queryRegistry: async () => `    (Default)    REG_SZ    "${registeredExe()}" "%1"`,
    },
  });
  opened.push({ sources, helper });
  const library = await openLibrary({
    paths: dataPaths(dataDir),
    cacheDir,
    builtinSkins: path.join(root, 'builtin'),
    local: sources,
    logger: { warn: () => {}, error: () => {} },
  });
  return { library, sources, ask: async (id) => (await library.skinPresence([id]))[0]! };
}

/** Waits until the record of the application's own skins is written and has `text`. */
async function recordHas(text: string): Promise<void> {
  const file = path.join(root, 'cache', 'local', 'imported-skins.json');
  await until(async () => (await readFile(file, 'utf-8').catch(() => '')).includes(text));
}

/** An earlier run that read both installations to the end. */
async function earlierRun(): Promise<void> {
  const { sources } = await run();
  await sources.start();
  await settled(sources);
  await sources.close();
}

describe('the skins of a local installation', () => {
  it('are here while listed and gone once a full read of this run lacks them', async () => {
    const { sources, ask } = await run();
    await sources.start();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toEqual({ state: 'here', name: 'Clean' });
    expect(await ask('stable:clean skin')).toEqual({ state: 'here', name: 'Clean' });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ state: 'here', name: 'Lazer 2' });
    // Never listed, as far as is known: it may be of another installation.
    expect(await ask('stable:Never There')).toEqual(ELSEWHERE);

    await rm(path.join(stable, 'Skins', 'Clean Skin'), { recursive: true });
    await writeLazer([OTHER_LAZER_SKIN]);
    // The indexes are older than the change: they prove nothing about these skins.
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'away', reason: 'unreadable' });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ state: 'here', name: 'Lazer 2' });
    await sources.rescan();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toEqual({ state: 'gone', name: 'Clean' });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ state: 'gone', name: 'Lazer 2' });
  });

  it('are away while the installation is off, by the name they had', async () => {
    await earlierRun();
    const first = await run();
    await first.library.configureSource({ source: 'stable', mode: 'off' });
    await first.library.configureSource({ source: 'lazer', mode: 'off' });
    const off = { state: 'away', reason: 'off' };
    expect(await first.ask('stable:Clean Skin')).toEqual({ ...off, name: 'Clean' });
    await first.sources.close();
    // Off from the start: the name is that of the index cached.
    const { ask } = await run();
    expect(await ask('stable:Clean Skin')).toEqual({ ...off, name: 'Clean' });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ ...off, name: 'Lazer 2' });
    expect(await ask('stable:Never There')).toEqual({ ...off, name: null });
  });

  it('are away while the folder is not there, and here again when it is back', async () => {
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    await rename(stable, `${stable}-unplugged`);
    await rename(lazer, `${lazer}-unplugged`);
    const away = { state: 'away', reason: 'unreadable' };
    // Before anything looked at the folders again, and after.
    for (let looked = 0; looked < 2; looked++) {
      expect(await ask('stable:Clean Skin')).toEqual({ ...away, name: 'Clean' });
      expect(await ask('stable:Never There')).toMatchObject({ state: 'away', name: null });
      expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ ...away, name: 'Lazer 2' });
      await library.checkSources();
      await settled(sources);
    }
    await rename(`${stable}-unplugged`, stable);
    await rename(`${lazer}-unplugged`, lazer);
    await library.checkSources();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toEqual({ state: 'here', name: 'Clean' });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ state: 'here', name: 'Lazer 2' });
  });

  it('are away until the first read of this run ends, whatever the cached list says', async () => {
    await earlierRun();
    const { sources, ask } = await run();
    const holds: (() => void)[] = [];
    for (const source of ['stable', 'lazer'] as const) {
      const { adapter } = sources['entries'][source];
      const scan = adapter.scan.bind(adapter);
      const held = new Promise<void>((resolve) => holds.push(resolve));
      adapter.scan = async (request) => held.then(() => scan(request));
    }
    await sources.start();
    const reading = { state: 'away', name: null, reason: 'reading' };
    expect(await ask('stable:Never There')).toEqual(reading);
    expect(await ask(`lazer:${LAZER_SKIN.replace(/2$/, '9')}`)).toEqual(reading);
    expect(await ask('stable:Clean Skin')).toEqual({ state: 'here', name: 'Clean' });
    for (const release of holds) release();
    await settled(sources);
    expect(await ask('stable:Never There')).toEqual(ELSEWHERE);
  });

  it('are away when the Skins folder is missing or the skin is there but unread', async () => {
    await writeFile(path.join(stable, 'Skins', 'Broken'), 'a file where the folder was');
    const { sources, ask } = await run();
    await sources.start();
    await settled(sources);
    expect(await ask('stable:Broken')).toMatchObject({ state: 'away', reason: 'unreadable' });
    await rename(path.join(stable, 'Skins'), path.join(stable, 'Skins-moved'));
    await sources.rescan();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toEqual({
      state: 'away',
      name: 'Clean',
      reason: 'unreadable',
    });
  });

  it('are away when lazer’s list has entries that were not understood', async () => {
    await writeLazer([OTHER_LAZER_SKIN]);
    await appendFile(
      indexFile,
      `${JSON.stringify({ type: 'skin', id: LAZER_SKIN, name: 'No files', files: 5 })}\n`,
    );
    const { sources, ask } = await run();
    await sources.start();
    await settled(sources);
    expect(await ask(`lazer:${LAZER_SKIN}`)).toMatchObject({ state: 'away' });
    expect(await ask(`lazer:${LAZER_SKIN.replace(/2$/, '9')}`)).toEqual(ELSEWHERE);
  });
});

/** A second stable installation, whose only skin is `Other Skin`. */
async function otherStable(): Promise<string> {
  const folder = path.join(root, 'other-osu');
  await makeFakeStableInstall(folder);
  await rename(path.join(folder, 'Skins', 'Clean Skin'), path.join(folder, 'Skins', 'Other Skin'));
  await mkdir(path.join(folder, 'Skins', 'Kept'));
  return folder;
}

describe('the skins of an installation when another one is read', () => {
  const recordFile = () => path.join(root, 'cache', 'local', 'stable-skins.json');

  it('are not gone, in this run and the next, and are here again with their own', async () => {
    const other = await otherStable();
    const first = await run();
    await first.sources.start();
    await settled(first.sources);
    const elsewhere = { state: 'away', name: 'Clean', reason: 'elsewhere', folder: stable };
    await first.library.configureSource({ source: 'stable', mode: 'manual', path: other });
    await settled(first.sources);
    expect(await first.ask('stable:Other Skin')).toMatchObject({ state: 'here' });
    expect(await first.ask('stable:Clean Skin')).toEqual(elsewhere);
    await first.sources.close();

    const second = await run();
    await second.sources.start();
    await settled(second.sources);
    expect(await second.ask('stable:Clean Skin')).toEqual(elsewhere);
    await second.library.configureSource({ source: 'stable', mode: 'manual', path: stable });
    await settled(second.sources);
    expect(await second.ask('stable:Clean Skin')).toEqual({ state: 'here', name: 'Clean' });
    expect(await second.ask('stable:Other Skin')).toMatchObject({
      reason: 'elsewhere',
      folder: other,
    });
    // Its own folder, read again without it, is the proof.
    await rm(path.join(stable, 'Skins', 'Clean Skin'), { recursive: true });
    await second.library.checkSources();
    await settled(second.sources);
    expect(await second.ask('stable:Clean Skin')).toEqual({ state: 'gone', name: 'Clean' });
  });

  it('are not gone when detection takes the other one while the first is unplugged', async () => {
    const [usual, second] = await automaticFolders();
    await rename(stable, usual);
    await rename(await otherStable(), second);
    await writeLocalSourceSettings(path.join(root, 'settings', 'local-sources.json'), {
      stable: { mode: 'auto' },
      lazer: { mode: 'off' },
    });
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'here' });
    await rename(usual, `${usual}-unplugged`);
    await library.checkSources();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ reason: 'elsewhere', folder: usual });
    await rename(`${usual}-unplugged`, usual);
    await library.checkSources();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'here' });
  });

  it('are not gone for lazer either', async () => {
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    const other = path.join(root, 'other-lazer');
    await writeLazer([OTHER_LAZER_SKIN], other);
    await library.configureSource({ source: 'lazer', mode: 'manual', path: other });
    await settled(sources);
    expect(await ask(`lazer:${OTHER_LAZER_SKIN}`)).toMatchObject({ state: 'here' });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({
      state: 'away',
      name: 'Lazer 2',
      reason: 'elsewhere',
      folder: lazer,
    });
  });

  it('are not those of a lazer database whose read was cut short', async () => {
    const helper = new HelperClient({
      executable: process.execPath,
      args: [FAKE_HELPER, JSON.stringify({ indexFile, record: path.join(root, 'record') })],
      cacheDir: path.join(root, 'lazer-cache'),
    });
    const scan = (folder: string, onPartial?: () => void) =>
      scanLazer({
        root: folder,
        cacheDir: path.join(root, 'lazer-cache'),
        client: helper,
        ...(onPartial ? { onPartial } : {}),
      });
    try {
      await scan(lazer);
      const text = await readFile(indexFile, 'utf-8');
      const other = path.join(root, 'other-lazer');
      await writeLazer([OTHER_LAZER_SKIN], other);
      await expect(
        scan(other, () => {
          throw new Error('cut short');
        }),
      ).rejects.toThrow('cut short');
      const cacheDir = path.join(root, 'lazer-cache');
      expect((await cachedLazerIndex({ root: lazer, cacheDir }))!.index.counts.skins).toBe(2);
      expect(await cachedLazerIndex({ root: other, cacheDir })).toBeNull();
      expect((await readdir(cacheDir)).sort()).toEqual(['lazer-index.ndjson', 'lazer-meta.json']);
      await rm(path.join(other, 'client.realm'));
      expect(await scan(other)).toMatchObject({ index: null });
      expect((await cachedLazerIndex({ root: lazer, cacheDir }))!.index.counts.skins).toBe(2);
      await writeFile(indexFile, text);
      const { index } = await scan(lazer);
      expect(index!.listSkins().map((skin) => skin.name)).toEqual(['Lazer 2', 'Lazer 3']);
    } finally {
      await helper.close();
    }
  });

  it('are away when the record is lost or damaged', async () => {
    await earlierRun();
    await rm(path.join(stable, 'Skins', 'Clean Skin'), { recursive: true });
    await rm(path.join(root, 'cache', 'local', 'stable-index.json'));
    await writeFile(recordFile(), '{"format":1,"skins":{"clean skin":{"name":5}}}');
    const damaged = await run();
    await damaged.sources.start();
    await settled(damaged.sources);
    expect(await damaged.ask('stable:Clean Skin')).toEqual(ELSEWHERE);
  });

  it('are known from the index an earlier version cached', async () => {
    await earlierRun();
    await rm(recordFile());
    const other = await otherStable();
    await writeLocalSourceSettings(path.join(root, 'settings', 'local-sources.json'), {
      stable: { mode: 'manual', path: other },
      lazer: { mode: 'off' },
    });
    const { sources, ask } = await run();
    await sources.start();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ name: 'Clean', folder: stable });
  });
});

describe('a stable skin that one or two installations held', () => {
  type Reading = 'read' | 'unplugged' | 'off' | 'being read' | 'another';
  /** Where the skin is said to be: here, gone, or the folder or reason of its being away. */
  type Said = 'here' | 'gone' | 'in A' | 'in B' | 'off' | 'reading' | 'unreadable' | 'unknown';
  /** The folders the skin was listed in, those it was deleted from (read since), and how A is now. */
  const TABLE: [held: string, deleted: string, now: Reading, said: Said][] = [
    ['', '', 'read', 'unknown'],
    ['', '', 'unplugged', 'unreadable'],
    ['', '', 'off', 'off'],
    ['', '', 'being read', 'reading'],
    ['', '', 'another', 'unknown'],
    ['A', '', 'read', 'here'],
    ['A', '', 'unplugged', 'unreadable'],
    ['A', '', 'off', 'off'],
    ['A', '', 'being read', 'here'],
    ['A', '', 'another', 'in A'],
    ['A', 'A', 'read', 'gone'],
    ['A', 'A', 'unplugged', 'gone'],
    ['A', 'A', 'off', 'gone'],
    ['A', 'A', 'being read', 'gone'],
    ['A', 'A', 'another', 'gone'],
    ['B', '', 'read', 'in B'],
    ['B', '', 'unplugged', 'unreadable'],
    ['B', '', 'off', 'off'],
    ['B', '', 'being read', 'reading'],
    ['B', '', 'another', 'in B'],
    ['B', 'B', 'read', 'gone'],
    ['AB', '', 'read', 'here'],
    ['AB', '', 'unplugged', 'unreadable'],
    ['AB', '', 'off', 'off'],
    ['AB', '', 'being read', 'here'],
    ['AB', '', 'another', 'in B'],
    ['AB', 'A', 'read', 'in B'],
    ['AB', 'A', 'unplugged', 'unreadable'],
    ['AB', 'A', 'off', 'off'],
    ['AB', 'A', 'being read', 'reading'],
    ['AB', 'A', 'another', 'in B'],
    ['AB', 'B', 'read', 'here'],
    ['AB', 'B', 'unplugged', 'unreadable'],
    ['AB', 'B', 'off', 'off'],
    ['AB', 'B', 'being read', 'here'],
    ['AB', 'B', 'another', 'in A'],
    ['AB', 'AB', 'read', 'gone'],
    ['AB', 'AB', 'unplugged', 'gone'],
    ['AB', 'AB', 'off', 'gone'],
    ['AB', 'AB', 'being read', 'gone'],
    ['AB', 'AB', 'another', 'gone'],
  ];

  it.each(TABLE)('held by "%s", deleted from "%s", A %s: %s', async (held, deleted, now, said) => {
    const folders = { A: path.join(root, 'a'), B: path.join(root, 'b'), C: path.join(root, 'c') };
    const skinIn = (name: 'A' | 'B') => path.join(folders[name], 'Skins', 'Mine');
    for (const folder of Object.values(folders)) {
      await mkdir(path.join(folder, 'Songs'), { recursive: true });
      await mkdir(path.join(folder, 'Skins', 'Kept'), { recursive: true });
    }
    for (const name of ['A', 'B'] as const) if (held.includes(name)) await mkdir(skinIn(name));

    const { sources, library, ask } = await run();
    const configure = async (folder: string) => {
      await library.configureSource({ source: 'stable', mode: 'manual', path: folder });
      await settled(sources);
    };
    await library.configureSource({ source: 'lazer', mode: 'off' });
    for (const name of ['A', 'B'] as const) if (held.includes(name)) await configure(folders[name]);
    for (const name of ['A', 'B'] as const) {
      if (!deleted.includes(name)) continue;
      await rm(skinIn(name), { recursive: true });
      await configure(folders[name]);
    }

    let release = (): void => {};
    if (now === 'off') await library.configureSource({ source: 'stable', mode: 'off' });
    else if (now === 'another') await configure(folders.C);
    else if (now !== 'being read') await configure(folders.A);
    if (now === 'unplugged') {
      await rename(folders.A, `${folders.A}-unplugged`);
      await library.checkSources();
      await settled(sources);
    }
    let asking = ask;
    if (now === 'being read') {
      // The next run, whose first read of A does not end.
      await configure(folders.A);
      await sources.close();
      const next = await run();
      const { adapter } = next.sources['entries'].stable;
      const scan = adapter.scan.bind(adapter);
      const held = new Promise<void>((resolve) => (release = resolve));
      adapter.scan = async (request) => held.then(() => scan(request));
      await next.sources.start();
      asking = next.ask;
    }
    const found = await asking('stable:Mine');
    release();
    const words: Record<Said, object> = {
      here: { state: 'here' },
      gone: { state: 'gone', name: 'Mine' },
      'in A': { state: 'away', reason: 'elsewhere', folder: folders.A },
      'in B': { state: 'away', reason: 'elsewhere', folder: folders.B },
      off: { state: 'away', reason: 'off' },
      reading: { state: 'away', reason: 'reading' },
      unreadable: { state: 'away', reason: 'unreadable' },
      unknown: ELSEWHERE,
    };
    expect(found).toMatchObject(words[said]);
  });
});

describe('a folder that lists no skin at all', () => {
  it('proves nothing of an installation', async () => {
    const { sources, ask } = await run();
    await sources.start();
    await settled(sources);
    const skins = path.join(stable, 'Skins');
    await rename(skins, path.join(root, 'parked'));
    await mkdir(skins);
    // What a system leaves in a folder does not make it one of skins.
    await writeFile(path.join(skins, 'desktop.ini'), '');
    await writeLazer([]);
    await sources.rescan();
    await settled(sources);
    const away = { state: 'away', reason: 'unreadable' };
    expect(await ask('stable:Clean Skin')).toEqual({ ...away, name: 'Clean' });
    expect(await ask('stable:Never There')).toEqual({ ...away, name: null });
    expect(await ask(`lazer:${LAZER_SKIN}`)).toEqual({ ...away, name: 'Lazer 2' });
  });

  it('is still another one than the folder a skin was listed in', async () => {
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    const bare = await otherStable();
    await rm(path.join(bare, 'Skins'), { recursive: true });
    await mkdir(path.join(bare, 'Skins'));
    await library.configureSource({ source: 'stable', mode: 'manual', path: bare });
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ reason: 'elsewhere', folder: stable });
  });

  it('proves nothing of the library, however often it is read', async () => {
    const { library, ask } = await run();
    const skins = path.join(dataDir, 'skins');
    await rename(skins, path.join(root, 'parked'));
    const away = { state: 'away', name: 'Own', reason: 'unreadable' };
    for (let read = 0; read < 2; read++) {
      await library.rereadImported();
      expect(await ask('imported:Own')).toEqual(away);
    }
    await recordHas('"own"');
    expect(await (await run()).ask('imported:Own')).toEqual(away);
    await rm(skins, { recursive: true });
    await rename(path.join(root, 'parked'), skins);
    await library.rereadImported();
    expect(await ask('imported:Own')).toMatchObject({ state: 'here' });
  });

  it('is empty for certain when the last skin was deleted here', async () => {
    const { library, ask } = await run();
    const items = ['Own', 'Other', 'Kept'].map((name) => ({
      kind: 'skins' as const,
      id: `imported:${name}`,
    }));
    await library.deleteItems(items, (item) => rm(item, { recursive: true }));
    await library.rereadImported();
    expect(await ask('imported:Own')).toEqual({ state: 'gone', name: 'Own' });
  });
});

describe('looking for the folder of a stable skin that is away', () => {
  /** Counts the reads of stable from now on. */
  function countReads(sources: LocalSources): () => number {
    const { adapter } = sources['entries'].stable;
    const scan = adapter.scan.bind(adapter);
    let reads = 0;
    adapter.scan = (request) => {
      reads++;
      return scan(request);
    };
    return () => reads;
  }

  it('reads nothing until the folder is there again', async () => {
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    const reads = countReads(sources);
    const look = async (times: number) => {
      for (let n = 0; n < times; n++) {
        await library.findSkins(['stable:Clean Skin', 'imported:Own', 'nothing']);
        await settled(sources);
      }
    };
    await look(2);
    expect(reads()).toBe(0);
    await rename(stable, `${stable}-unplugged`);
    await look(2);
    expect(reads()).toBe(0);
    await rename(`${stable}-unplugged`, stable);
    await look(3);
    expect(reads()).toBe(1);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'here' });
    // Also after the installation was given up as missing.
    await rename(stable, `${stable}-unplugged`);
    await library.checkSources();
    await settled(sources);
    await look(2);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'away', reason: 'unreadable' });
    await rename(`${stable}-unplugged`, stable);
    await look(3);
    expect(reads()).toBe(2);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'here' });
  });

  it('reads nothing when another folder was chosen by hand, or the source is off', async () => {
    const { sources, library } = await run();
    await sources.start();
    await settled(sources);
    const other = await otherStable();
    await library.configureSource({ source: 'stable', mode: 'manual', path: other });
    await settled(sources);
    const index = path.join(root, 'cache', 'local', 'stable-index.json');
    const written = (await stat(index)).mtimeMs;
    const reads = countReads(sources);
    for (let n = 0; n < 3; n++) await library.findSkins(['stable:Clean Skin', 'stable:Never']);
    await settled(sources);
    await library.configureSource({ source: 'stable', mode: 'off' });
    await library.findSkins(['stable:Clean Skin']);
    await settled(sources);
    expect(reads()).toBe(0);
    expect((await stat(index)).mtimeMs).toBe(written);
  });

  it('finds a Skins folder that comes back alone, and reads once for it', async () => {
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    const skins = path.join(stable, 'Skins');
    await rename(skins, `${skins}-unplugged`);
    await library.checkSources();
    await settled(sources);
    const reads = countReads(sources);
    const look = async () => {
      await library.findSkins(['stable:Clean Skin', 'stable:../Songs']);
      await settled(sources);
    };
    await look();
    await mkdir(skins);
    await look();
    expect(reads()).toBe(0);
    await rm(skins, { recursive: true });
    await rename(`${skins}-unplugged`, skins);
    await look();
    await look();
    expect(reads()).toBe(1);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'here' });
  });

  it('reads only once for a skin that is there and is not listed all the same', async () => {
    const { sources, library } = await run();
    await sources.start();
    await settled(sources);
    const { adapter } = sources['entries'].stable;
    const reads = countReads(sources);
    adapter.skinThere = async () => true;
    for (let n = 0; n < 3; n++) {
      await library.findSkins(['stable:Never']);
      await settled(sources);
    }
    expect(reads()).toBe(1);
  });

  it('finds a skin the record has no folder for, once its folder is there', async () => {
    await rename(stable, `${stable}-unplugged`);
    await rename(lazer, `${lazer}-unplugged`);
    const { sources, library, ask } = await run();
    await sources.start();
    await settled(sources);
    const reads = countReads(sources);
    const wanted = ['stable:Clean Skin', `lazer:${LAZER_SKIN}`];
    const look = async () => {
      await library.findSkins(wanted);
      await settled(sources);
    };
    await look();
    expect(reads()).toBe(0);
    await rename(`${stable}-unplugged`, stable);
    await rename(`${lazer}-unplugged`, lazer);
    await look();
    expect(await ask(wanted[0]!)).toMatchObject({ state: 'here' });
    expect(await ask(wanted[1]!)).toMatchObject({ state: 'here' });
    // One that is nowhere starts no more reads.
    wanted.push('stable:Never');
    await look();
    await look();
    expect(reads()).toBe(1);
  });

  it('does not take up an installation that never held the skin', async () => {
    const [usual, second] = await automaticFolders();
    await mkdir(path.join(usual, 'Songs'), { recursive: true });
    await mkdir(path.join(second, 'Songs'), { recursive: true });
    const { sources, library } = await run();
    await sources.start();
    await settled(sources);
    await library.configureSource({ source: 'stable', mode: 'auto' });
    await settled(sources);
    await rename(usual, `${usual}-unplugged`);
    const reads = countReads(sources);
    await library.findSkins(['stable:Clean Skin']);
    await settled(sources);
    expect(reads()).toBe(0);
    expect((await library.sources())[0]).toMatchObject({ path: usual });
  });

  it('goes back to the first installation when detection finds it again', async () => {
    const [usual, second] = await automaticFolders();
    await rename(stable, usual);
    await rename(await otherStable(), second);
    const { sources, library, ask } = await run();
    await library.configureSource({ source: 'stable', mode: 'auto' });
    await settled(sources);
    await rename(usual, `${usual}-unplugged`);
    await library.checkSources();
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ reason: 'elsewhere', folder: usual });
    await rename(`${usual}-unplugged`, usual);
    await library.findSkins(['stable:Clean Skin']);
    await settled(sources);
    expect(await ask('stable:Clean Skin')).toMatchObject({ state: 'here' });
  });
});

describe('the application’s own skins', () => {
  it('are gone when the library folder is there without them', async () => {
    const { library, ask } = await run();
    expect(await ask('imported:Own')).toEqual({ state: 'here', name: 'Own' });
    expect(await ask('imported:Never')).toEqual(ELSEWHERE);
    await library.deleteItems([{ kind: 'skins', id: 'imported:Own' }], (item) =>
      rm(item, { recursive: true }),
    );
    expect(await ask('imported:Own')).toMatchObject({ state: 'gone' });
    expect(await ask('imported:Other')).toMatchObject({ state: 'here' });
  });

  it('follow the same rule: another library keeps its own, a deleted one is gone in the next run', async () => {
    const first = await run();
    expect(await first.ask('imported:Own')).toMatchObject({ state: 'here' });
    const other = path.join(root, 'other-library');
    await mkdir(path.join(other, 'skins'), { recursive: true });
    await first.library.exclusively(() => first.library.relocate(other, 'use'));
    const elsewhere = { state: 'away', name: 'Own', reason: 'elsewhere', folder: dataDir };
    expect(await first.ask('imported:Own')).toEqual(elsewhere);
    await first.library.exclusively(() => first.library.relocate(dataDir, 'use'));
    expect(await first.ask('imported:Own')).toMatchObject({ state: 'here' });

    // Deleted by hand: found by the next listing of the folder.
    await rm(path.join(dataDir, 'skins', 'Own'), { recursive: true });
    expect(await first.ask('imported:Own')).toMatchObject({ state: 'away', reason: 'unreadable' });
    await first.library.rereadImported();
    expect(await first.ask('imported:Own')).toEqual({ state: 'gone', name: 'Own' });
    await rm(path.join(dataDir, 'skins', 'Other'), { recursive: true });
    await recordHas('"own":{"id":"Own","name":"Own","folders":[]}');
    const second = await run();
    expect(await second.ask('imported:Own')).toEqual({ state: 'gone', name: 'Own' });
    expect(await second.ask('imported:Other')).toEqual({ state: 'gone', name: 'Other' });
  });

  it('go along when the library is moved', async () => {
    const { library, ask } = await run();
    const to = path.join(root, 'moved-library');
    await library.exclusively(async () => {
      await rename(dataDir, to);
      await library.relocate(to, 'move');
    });
    expect(await ask('imported:Own')).toMatchObject({ state: 'here' });
    await library.deleteItems([{ kind: 'skins', id: 'imported:Own' }], (item) =>
      rm(item, { recursive: true }),
    );
    expect(await ask('imported:Own')).toEqual({ state: 'gone', name: 'Own' });
  });

  it('are away while an import replaces the folder of one that is listed', async () => {
    const { ask } = await run();
    const folder = path.join(dataDir, 'skins', 'Own');
    await rename(folder, path.join(root, 'parked'));
    expect(await ask('imported:Own')).toEqual({ state: 'away', name: 'Own', reason: 'unreadable' });
    await rename(path.join(root, 'parked'), folder);
    expect(await ask('imported:Own')).toMatchObject({ state: 'here' });
  });

  it('are away when the library folder cannot be reached', async () => {
    const { ask } = await run();
    await rename(dataDir, `${dataDir}-unplugged`);
    expect(await ask('imported:Own')).toEqual({ state: 'away', name: 'Own', reason: 'unreadable' });
    expect(await ask('imported:Never')).toMatchObject({ state: 'away' });
  });
});

describe('the skins listed once and not now', () => {
  it('are known by the id and name they had, those away and those gone', async () => {
    await earlierRun();
    const first = await run();
    await first.library.configureSource({ source: 'stable', mode: 'off' });
    await rm(path.join(dataDir, 'skins', 'Own'), { recursive: true });
    await first.library.rereadImported();
    await writeLazer([OTHER_LAZER_SKIN]);
    await first.sources.rescan();
    await settled(first.sources);
    const unlisted = [
      { id: 'imported:Own', name: 'Own', state: 'gone' },
      { id: 'stable:Clean Skin', name: 'Clean', state: 'away' },
      { id: `lazer:${LAZER_SKIN}`, name: 'Lazer 2', state: 'gone' },
    ];
    const known = async (library: LibraryService) =>
      (await library.unlistedSkins()).filter(({ name }) =>
        ['Own', 'Clean', 'Lazer 2'].includes(name),
      );
    expect(await known(first.library)).toEqual(unlisted);
    await first.sources.close();
    // From the record alone.
    expect(await known((await run()).library)).toEqual(unlisted);
  });

  it('leave out what is listed', async () => {
    const { sources, library } = await run();
    await sources.start();
    await settled(sources);
    expect(await library.unlistedSkins()).toEqual([]);
  });
});

it('a skin of a source this version does not know is away', async () => {
  const { library } = await run();
  expect(await library.skinPresence(['cloud:x', '', 'imported:Own'])).toMatchObject([
    { state: 'away' },
    { state: 'away' },
    { state: 'here' },
  ]);
});
