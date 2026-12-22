import { appendFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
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
import { makeTempRoot, removeTempRoot, settled } from './helpers.ts';

const FAKE_HELPER = fileURLToPath(
  new URL('../../../test-support/fake-helper.mjs', import.meta.url),
);
const LAZER_SKIN = '2a000000-0000-4000-8000-000000000002';
const OTHER_LAZER_SKIN = '2a000000-0000-4000-8000-000000000003';

let root: string;
let stable: string;
let lazer: string;
let dataDir: string;
let indexFile: string;
let opened: { sources: LocalSources; helper: HelperClient }[];

beforeEach(async () => {
  root = await makeTempRoot();
  stable = path.join(root, 'osu!');
  lazer = path.join(root, 'lazer');
  dataDir = path.join(root, 'library');
  indexFile = path.join(root, 'index.ndjson');
  await makeFakeStableInstall(stable);
  await writeLazer([LAZER_SKIN, OTHER_LAZER_SKIN]);
  for (const name of ['Own', 'Other']) {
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

async function writeLazer(ids: string[]): Promise<void> {
  await rm(lazer, { recursive: true, force: true });
  const { indexText } = await makeFakeLazerInstall(lazer, {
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
      queryRegistry: async () => null,
    },
  });
  opened.push({ sources, helper });
  const library = await openLibrary({
    paths: dataPaths(dataDir),
    builtinSkins: path.join(root, 'builtin'),
    local: sources,
    logger: { warn: () => {}, error: () => {} },
  });
  return { library, sources, ask: async (id) => (await library.skinPresence([id]))[0]! };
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
    expect(await ask('stable:Never There')).toEqual({ state: 'gone', name: null });

    await rm(path.join(stable, 'Skins', 'Clean Skin'), { recursive: true });
    await writeLazer([OTHER_LAZER_SKIN]);
    // The index is older than the change: it proves nothing about this skin.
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
      expect(await ask('stable:Never There')).toMatchObject(away);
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
    expect(await ask('stable:Never There')).toEqual({ state: 'gone', name: null });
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
    expect(await ask(`lazer:${LAZER_SKIN.replace(/2$/, '9')}`)).toMatchObject({ state: 'gone' });
  });
});

describe('the application’s own skins', () => {
  it('are gone when the library folder is there without them', async () => {
    const { library, ask } = await run();
    expect(await ask('imported:Own')).toEqual({ state: 'here', name: 'Own' });
    expect(await ask('imported:Never')).toEqual({ state: 'gone', name: null });
    await library.deleteItems([{ kind: 'skins', id: 'imported:Own' }], (item) =>
      rm(item, { recursive: true }),
    );
    expect(await ask('imported:Own')).toMatchObject({ state: 'gone' });
    expect(await ask('imported:Other')).toMatchObject({ state: 'here' });
  });

  it('are away when the library folder cannot be reached', async () => {
    const { ask } = await run();
    await rename(dataDir, `${dataDir}-unplugged`);
    expect(await ask('imported:Own')).toEqual({ state: 'away', name: 'Own', reason: 'unreadable' });
    expect(await ask('imported:Never')).toMatchObject({ state: 'away' });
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
