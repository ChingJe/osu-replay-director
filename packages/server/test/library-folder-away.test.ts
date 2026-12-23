import { mkdir, readlink, rm } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveFolder } from '../../../test-support/move-folder.ts';
import { osrFile } from '../../../test-support/osr.ts';
import type { AppServices } from '../src/app-services.ts';
import { dataPaths } from '../src/data-dir.ts';
import { importBytes, makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig, namesIn, oneSet } from './library-rig.ts';

const ID = 'aaaaaaaaaaaa';
const META = {
  name: 'T',
  plays: [{ kind: 'replay' as const, hash: 'a'.repeat(32) }],
  title: 'T',
  subtitle: 'S',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};
const UNREACHABLE = { code: 'FOLDER_UNREACHABLE' };

let root: string;
let rig: LibraryRig;
let services: AppServices | undefined;
let disk: string;

beforeEach(async () => {
  root = await makeTempRoot();
  rig = new LibraryRig(root);
  disk = path.join(root, 'disk');
  await rig.makeLibrary();
  await rig.choose();
});
afterEach(async () => {
  await services?.close();
  services = undefined;
  vi.unstubAllEnvs();
  await removeTempRoot(root);
});

const unplug = () => moveFolder(disk, path.join(root, 'unplugged'));
const plugIn = () => moveFolder(path.join(root, 'unplugged'), disk);

/** A folder of the library that is a link into `disk`. */
async function linked(name: string): Promise<{ link: string; place: string }> {
  const place = path.join(disk, name);
  await mkdir(place, { recursive: true });
  return { link: await rig.link(name, place), place };
}

async function start(): Promise<AppServices> {
  services = await rig.start({ askLinks: async () => true });
  return services;
}

describe.each([
  ['projects', 'projects'],
  ['assets', 'assets'],
  ['layout-presets', 'layoutPresets'],
  ['style-drafts', 'styleDrafts'],
  ['songs', 'songs'],
] as const)('a link in the place of %s whose drive goes away', (name, key) => {
  it('is told of, and takes no writes until it is back', async () => {
    const { link, place } = await linked(name);
    const { libraryLocation } = await start();
    expect(await libraryLocation.problem()).toBeNull();
    await expect(libraryLocation.refuseWrites([key])).resolves.toBeUndefined();

    await unplug();
    const problem = { kind: 'folderAway', folder: link, place, away: [link] };
    expect(await libraryLocation.problem()).toEqual(problem);
    expect((await libraryLocation.location()).problem).toEqual(problem);
    await expect(libraryLocation.refuseWrites([key])).rejects.toMatchObject({
      ...UNREACHABLE,
      message: expect.stringContaining(link),
    });
    expect(await libraryLocation.writable(key)).toBe(false);
    await expect(libraryLocation.refuseWrites(['root'])).resolves.toBeUndefined();

    await plugIn();
    expect(await libraryLocation.problem(true)).toBeNull();
    expect(await libraryLocation.writable(key)).toBe(true);
    expect(rig.events).toContainEqual(['library.problemChanged', { problem: null }]);
  });
});

it('opens with the drive of the projects away, and has them again without a restart', async () => {
  const { link, place } = await linked('projects');
  const first = await start();
  await first.projects.save(ID, META, { kept: true }, true);
  await first.close();
  await unplug();

  const { projects, libraryLocation } = await start();
  expect(libraryLocation.path).toBe(rig.chosen);
  expect(await libraryLocation.problem()).toMatchObject({ kind: 'folderAway', folder: link });
  await expect(projects.list()).rejects.toMatchObject(UNREACHABLE);
  await expect(projects.save(ID, META, { edited: true }, false)).rejects.toMatchObject(UNREACHABLE);
  await expect(libraryLocation.openChosen()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await readlink(link)).toContain(place);
  expect(await namesIn(root)).not.toContain('disk');

  await plugIn();
  expect((await libraryLocation.openChosen()).problem).toBeNull();
  expect((await projects.list()).map(({ id }) => id)).toEqual([ID]);
  await projects.save(ID, META, { edited: true }, false);
  expect(await projects.get(ID)).toMatchObject({ project: { edited: true } });
});

it('is told of in the default library too, and in one that is fixed', async () => {
  await rig.writeSettings('app-settings.json', {});
  await rig.makeLibrary(rig.defaultDir);
  await mkdir(path.join(disk, 'assets'), { recursive: true });
  const folder = await rig.link('assets', path.join(disk, 'assets'), rig.defaultDir);
  const { libraryLocation } = await start();
  await unplug();
  expect(await libraryLocation.problem()).toMatchObject({ kind: 'folderAway', folder });
  await services!.close();
  services = await rig.start({ dataDirFixed: true, askLinks: async () => true });
  expect(await services.libraryLocation.problem()).toMatchObject({ kind: 'folderAway', folder });
});

it('names every folder that is away, one of them first', async () => {
  const links = [(await linked('assets')).link, (await linked('projects')).link];
  const { libraryLocation } = await start();
  await unplug();
  const problem = await libraryLocation.problem();
  if (problem?.kind !== 'folderAway') throw new Error(String(problem?.kind));
  expect(problem.away[0]).toBe(problem.folder);
  expect([...problem.away].sort()).toEqual(links.sort());
});

it('leaves a plain folder that is not made yet alone', async () => {
  const { libraryLocation } = await start();
  const places = Object.keys(dataPaths('')) as (keyof ReturnType<typeof dataPaths>)[];
  await expect(libraryLocation.refuseWrites(places)).resolves.toBeUndefined();
  expect(await libraryLocation.problem()).toBeNull();
});

it('imports and deletes beatmaps while only the drive of the skins is away', async () => {
  await linked('skins');
  const { library } = await start();
  await unplug();
  const added = await importBytes(library, root, 'later.osz', oneSet);
  expect(added).toMatchObject({ ok: true, type: 'beatmapset' });
  expect(await importBytes(library, root, 'skin.osk', oneSet)).toMatchObject({
    ok: false,
    error: UNREACHABLE,
  });
  if (!added.ok) return;
  const trash = async (folder: string) => rm(folder, { recursive: true });
  const [deleted] = await library.deleteItems([{ kind: 'songs', id: added.id }], trash);
  expect(deleted).toMatchObject({ ok: true });
  await expect(library.deleteItems([{ kind: 'skins', id: 'x' }], trash)).rejects.toMatchObject(
    UNREACHABLE,
  );
  expect(await namesIn(root)).not.toContain('disk');
});

it.each([
  ['skins', true],
  ['songs', true],
  ['replays', false],
] as const)(
  'takes a downloaded replay while the drive of the %s is away: %s',
  async (name, taken) => {
    const { link } = await linked(name);
    const { library } = await start();
    await unplug();
    const about = { fileName: 'a.osr', apiScoreId: 1 };
    const result = await library.importDownloadedReplay(osrFile(), about);
    // Named by the check before the replay is taken; a write that fails does not name it.
    const refused = { ...UNREACHABLE, message: expect.stringContaining(link) };
    expect(result).toMatchObject(taken ? { ok: true } : { ok: false, error: refused });
  },
);
