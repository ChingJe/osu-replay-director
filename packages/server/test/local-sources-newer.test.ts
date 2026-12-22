import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import type { AppServices } from '../src/app-services.ts';
import { autoStableFolder, makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig } from './library-rig.ts';

const byNewer = {
  code: 'NEWER_VERSION',
  message:
    'The file with your osu! folders was made by a newer version of osu-replay-director. Update the app to open it.',
};

let root: string;
let rig: LibraryRig;
let services: AppServices | undefined;

beforeEach(async () => {
  root = await makeTempRoot();
  rig = new LibraryRig(root);
  await mkdir(path.join(root, 'settings'));
});
afterEach(async () => {
  await services?.close();
  services = undefined;
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

const file = (): string => rig.settingsFile('local-sources.json');

it('stays as it is when a newer version wrote it, whatever is set, and both osu! are looked for', async () => {
  const { root: osu } = await makeFakeStableInstall(autoStableFolder(rig.home));
  const newer = JSON.stringify({ version: 2, sources: [{ kind: 'stable', folder: '/elsewhere' }] });
  await writeFile(file(), newer);
  await rig.makeLibrary();
  for (let run = 0; run < 2; run++) {
    services = await rig.start();
    const { local, libraryLocation } = services;
    const statuses = await local.currentStatuses();
    expect(statuses).toMatchObject([
      { mode: 'auto', path: osu, newerFile: true },
      { mode: 'auto', newerFile: true },
    ]);
    for (const status of statuses) expect(status).not.toHaveProperty('chooseAgain');
    for (const source of ['stable', 'lazer'] as const) {
      await expect(local.configure({ source, mode: 'off' })).rejects.toMatchObject(byNewer);
      await expect(local.configure({ source, mode: 'auto' })).rejects.toMatchObject(byNewer);
    }
    await expect(local.osuFolders.refuseNewFolder()).rejects.toMatchObject(byNewer);
    await expect(libraryLocation.use(rig.chosen)).rejects.toMatchObject(byNewer);
    await expect(libraryLocation.move(path.join(root, 'moved'))).rejects.toMatchObject(byNewer);
    // What was found is still kept clear of, and other files can be written.
    await expect(local.osuFolders.refuse(path.join(osu, 'a.mp4'))).rejects.toMatchObject({
      code: 'WRITE_FAILED',
    });
    await local.osuFolders.refuse(path.join(root, 'Videos', 'a.mp4'));
    await services.close();
  }
  expect(await readFile(file(), 'utf8')).toBe(newer);
  expect(await readdir(path.join(root, 'settings'))).not.toContain('local-sources.json.damaged');
});

it('is read again, and can be set, once a file of this version is in its place', async () => {
  await writeFile(file(), JSON.stringify({ version: 2 }));
  services = await rig.start();
  const { local } = services;
  await local.currentStatuses();
  await rig.writeSettings('local-sources.json', {
    stable: { mode: 'auto' },
    lazer: { mode: 'off' },
  });
  expect(await local.configure({ source: 'stable', mode: 'off' })).not.toHaveProperty('newerFile');
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({
    version: 1,
    stable: { mode: 'off' },
    lazer: { mode: 'off' },
  });
});

it.each([
  ['no version', {}],
  ['a version that is not whole', { version: 1.5 }],
  ['version 0', { version: 0 }],
  ['a version below 0', { version: -1 }],
])('is damaged, not newer, with %s', async (_name, version) => {
  const text = JSON.stringify({ ...version, stable: { mode: 'off' }, lazer: { mode: 'off' } });
  await writeFile(file(), text);
  services = await rig.start();
  const { local } = services;
  const statuses = await local.currentStatuses();
  for (const status of statuses) {
    expect(status.chooseAgain).toBe(true);
    expect(status).not.toHaveProperty('newerFile');
  }
  await local.configure({ source: 'stable', mode: 'off' });
  expect(await readFile(`${file()}.damaged`, 'utf8')).toBe(text);
});
