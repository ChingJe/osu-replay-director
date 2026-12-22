import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import type { AppServices } from '../src/app-services.ts';
import type { LinkQuestion } from '../src/library/library-entry.ts';
import { autoStableFolder, makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig, namesIn } from './library-rig.ts';

const drive = vi.hoisted(() => ({
  root: null as string | null,
  /** Null: no answer ever comes. */
  code: 'EISDIR' as string | null,
  calls: ['realpath'],
}));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  type Call = (target: unknown, ...rest: unknown[]) => Promise<unknown>;
  const guarded = Object.fromEntries(
    (['stat', 'lstat', 'realpath', 'readFile', 'readdir'] as const).map((name) => {
      const call: Call = (target, ...rest) => {
        const { root, code, calls } = drive;
        if (root === null || !calls.includes(name) || !String(target).startsWith(root)) {
          return (actual[name] as unknown as Call)(target, ...rest);
        }
        if (code === null) return new Promise(() => {});
        return Promise.reject(Object.assign(new Error(code), { code }));
      };
      return [name, call];
    }),
  );
  return { ...actual, ...guarded, default: { ...actual, ...guarded } };
});

let rig: LibraryRig;
let disk: string;
let opened: AppServices[];
let questions: LinkQuestion[];
let answer: boolean | (() => Promise<boolean>);

beforeEach(async () => {
  rig = new LibraryRig(await makeTempRoot());
  disk = path.join(rig.root, 'disk', 'Songs');
  await mkdir(disk, { recursive: true });
  await writeFile(path.join(disk, 'other.txt'), 'x');
  await rig.makeLibrary();
  opened = [];
  questions = [];
  answer = true;
});
afterEach(async () => {
  Object.assign(drive, { root: null, code: 'EISDIR', calls: ['realpath'] });
  await Promise.all(opened.map((app) => app.close()));
  vi.unstubAllEnvs();
  await removeTempRoot(rig.root);
});

async function start(...more: Parameters<LibraryRig['start']>): Promise<AppServices> {
  const app = await rig.start({
    askLinks: async (question) => {
      questions.push(question);
      return typeof answer === 'boolean' ? answer : answer();
    },
    ...more[0],
  });
  opened.push(app);
  return app;
}

const appSettings = async () =>
  JSON.parse(await readFile(rig.settingsFile('app-settings.json'), 'utf8')) as unknown;

const WAYS: Record<string, () => Promise<AppServices>> = {
  'at the start': async () => {
    await rig.choose(await kept());
    return start();
  },
  'by Try again': async () => {
    await rig.choose(await kept());
    await rename(rig.chosen, `${rig.chosen} away`);
    const app = await start();
    await rename(`${rig.chosen} away`, rig.chosen);
    await app.libraryLocation.openChosen().catch(() => {});
    return app;
  },
  'by choosing it': async () => {
    await rig.writeSettings('app-settings.json', await kept());
    const app = await start();
    await app.libraryLocation.use(rig.chosen).catch(() => {});
    return app;
  },
};
let confirmed: string[] = [];
const kept = async () => (confirmed.length === 0 ? {} : { linkedFolders: confirmed });
afterEach(() => (confirmed = []));

describe.each(Object.entries(WAYS))('a library opened %s', (way, open) => {
  const no = way === 'at the start' ? 'default' : 'stay';

  it('asks nothing without a link', async () => {
    const app = await open();
    expect(app.libraryLocation.path).toBe(rig.chosen);
    expect(questions).toEqual([]);
  });

  it('asks nothing about a place that was confirmed', async () => {
    await rig.link('songs', disk);
    confirmed = [disk];
    const app = await open();
    expect(await app.libraryLocation.location()).toMatchObject({ path: rig.chosen, problem: null });
    expect(questions).toEqual([]);
  });

  it('asks about another place once, and opens after a yes', async () => {
    await rig.link('songs', disk);
    const app = await open();
    expect(await app.libraryLocation.location()).toMatchObject({ path: rig.chosen, problem: null });
    expect(questions).toEqual([{ links: [{ name: 'songs', place: disk }], no }]);
    expect(await appSettings()).toEqual({
      version: 1,
      libraryDir: rig.chosen,
      linkedFolders: [disk],
    });
    expect((await start()).libraryLocation.path).toBe(rig.chosen);
    expect(questions).toHaveLength(1);
  });

  it('stays closed after a no, with nothing written there', async () => {
    const link = await rig.link('songs', disk);
    const before = await namesIn(disk);
    answer = false;
    const app = await open();
    expect(app.libraryLocation.path).toBe(rig.defaultDir);
    expect(questions).toHaveLength(1);
    expect(await namesIn(disk)).toEqual(before);
    expect(await app.libraryLocation.problem()).toEqual(
      way === 'by choosing it' ? null : { kind: 'unconfirmed', folder: link },
    );
    const chosen = way === 'by choosing it' ? {} : { libraryDir: rig.chosen };
    expect(await appSettings()).toEqual({ version: 1, ...chosen });
  });

  it('is not opened, nor asked about, with a link into the Songs of osu!', async () => {
    const { root: osu } = await makeFakeStableInstall(autoStableFolder(rig.home));
    const link = await rig.link('songs', path.join(osu, 'Songs'));
    confirmed = [path.join(osu, 'Songs')];
    const before = await namesIn(osu);
    const app = await open();
    expect(app.libraryLocation.path).toBe(rig.defaultDir);
    expect(questions).toEqual([]);
    expect(await app.libraryLocation.problem()).toEqual(
      way === 'by choosing it' ? null : { kind: 'osuData', folder: link },
    );
    expect(await namesIn(osu)).toEqual(before);
  });
});

describe('the question about links', () => {
  it('comes again when a link leads to another place', async () => {
    await rig.choose();
    await rig.link('songs', disk);
    await start();
    const elsewhere = path.join(rig.root, 'disk', 'Elsewhere');
    await mkdir(elsewhere);
    await rig.link('songs', elsewhere);
    await start();
    expect(questions.map(({ links }) => links[0]!.place)).toEqual([disk, elsewhere]);
  });

  it('names every folder that is not confirmed, and no other', async () => {
    const places = ['a', 'b', 'c'].map((name) => path.join(rig.root, 'disk', name));
    for (const place of places) await mkdir(place);
    await rig.choose({ linkedFolders: [places[0]] });
    await rig.link('songs', places[0]!);
    await rig.link('assets', places[1]!);
    await rig.link('layout-presets', places[2]!);
    await rig.link('skins', path.join(rig.chosen, 'replays'));
    await start();
    expect(questions).toHaveLength(1);
    expect(questions[0]!.links).toEqual([
      { name: 'assets', place: places[1] },
      { name: 'layout-presets', place: places[2] },
    ]);
  });

  it('is not needed for plain folders on a drive that does not tell real paths', async () => {
    await rig.choose();
    drive.root = rig.chosen;
    const app = await start();
    expect(await app.libraryLocation.location()).toMatchObject({ path: rig.chosen, problem: null });
    expect(questions).toEqual([]);
  });

  it('names what the link says when the place does not tell its real path', async () => {
    await rig.choose();
    await rig.link('songs', disk);
    drive.root = disk;
    const app = await start();
    expect(app.libraryLocation.path).toBe(rig.chosen);
    expect(questions[0]!.links).toEqual([{ name: 'songs', place: disk }]);
  });

  it('does not open a library once osu! turns out to be there meanwhile', async () => {
    const { root: osu } = await makeFakeStableInstall(path.join(rig.root, 'later'));
    await rig.choose();
    const songs = path.join(autoStableFolder(rig.home), 'Songs');
    const link = await rig.link('songs', songs);
    await mkdir(songs, { recursive: true });
    await rename(songs, `${songs} away`);
    await mkdir(songs);
    answer = async () => {
      await rm(autoStableFolder(rig.home), { recursive: true });
      await rename(osu, autoStableFolder(rig.home));
      return true;
    };
    const app = await start();
    expect(await app.libraryLocation.problem()).toEqual({ kind: 'osuData', folder: link });
  });

  it('is asked of the default library too, which a no does not open', async () => {
    await rig.makeLibrary(rig.defaultDir);
    await rig.link('songs', disk, rig.defaultDir);
    const before = await namesIn(disk);
    answer = false;
    await expect(start()).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(questions).toEqual([{ links: [{ name: 'songs', place: disk }], no: 'quit' }]);
    expect(await namesIn(disk)).toEqual(before);
    answer = true;
    expect((await start()).libraryLocation.path).toBe(rig.defaultDir);
    await start();
    expect(questions).toHaveLength(2);
  });

  it('leaves the damaged file that names the library as it is', async () => {
    await rig.makeLibrary(rig.defaultDir);
    await rig.link('songs', disk, rig.defaultDir);
    await rig.choose();
    await writeFile(rig.settingsFile('app-settings.json'), '{"half');
    const app = await start();
    expect(questions).toHaveLength(1);
    expect((await app.libraryLocation.problem())?.kind).toBe('damaged');
    expect(await readFile(rig.settingsFile('app-settings.json'), 'utf8')).toBe('{"half');
  });

  it('stops a start that nobody can be asked in', async () => {
    await rig.choose();
    await rig.link('songs', disk);
    const before = await namesIn(disk);
    const refused = expect(start({ askLinks: undefined })).rejects;
    await refused.toMatchObject({
      name: 'LinksUnconfirmed',
      message: expect.stringMatching(/“songs” .* leads to .*Open the app once/),
    });
    expect(await namesIn(disk)).toEqual(before);
    await start();
    expect((await start({ askLinks: undefined })).libraryLocation.path).toBe(rig.chosen);
  });

  it('is not asked of a library that ORD_DATA_DIR names, only answered in the settings', async () => {
    await rig.link('songs', disk);
    const fixed = { dataDir: rig.chosen, dataDirFixed: true };
    await expect(start(fixed)).rejects.toMatchObject({
      name: 'LinksUnconfirmed',
      message: expect.stringMatching(/ORD_DATA_DIR.*choose this library in the settings/),
    });
    expect(questions).toEqual([]);
    const { libraryLocation } = await start();
    await libraryLocation.use(rig.chosen);
    expect((await start(fixed)).libraryLocation.path).toBe(rig.chosen);
    expect(questions).toHaveLength(1);
  });

  it.each(['Screenshots', 'Exports'])('knows that %s belongs to osu!', async (name) => {
    const { root: osu } = await makeFakeStableInstall(autoStableFolder(rig.home));
    await mkdir(path.join(osu, name), { recursive: true });
    await rig.choose();
    const link = await rig.link('assets', path.join(osu, name));
    const app = await start();
    expect(await app.libraryLocation.problem()).toEqual({ kind: 'osuData', folder: link });
    expect(questions).toEqual([]);
  });
});

describe('a drive that never answers', () => {
  const nas = () => path.join(rig.root, 'nas');
  const LIMIT_MS = 1500;

  async function timed(open: () => Promise<AppServices>): Promise<[AppServices, number]> {
    Object.assign(drive, {
      root: nas(),
      code: null,
      calls: ['stat', 'lstat', 'realpath', 'readFile', 'readdir'],
    });
    const before = performance.now();
    const app = await open();
    return [app, performance.now() - before];
  }

  it('with osu! on it delays a start without links by its limit at most', async () => {
    await rig.choose();
    const alone = performance.now();
    await start();
    const usual = performance.now() - alone;
    await rig.writeSettings('local-sources.json', {
      stable: { mode: 'manual', path: path.join(nas(), 'osu!'), songsPath: path.join(nas(), 'S') },
      lazer: { mode: 'auto' },
    });
    const [app, took] = await timed(start);
    expect(app.libraryLocation.path).toBe(rig.chosen);
    expect(questions).toEqual([]);
    expect(took - usual).toBeLessThan(LIMIT_MS + 500);
  });

  it('with a folder of the library on it opens the default library', async () => {
    await rig.choose();
    const link = await rig.link('songs', path.join(nas(), 'songs'));
    const [app] = await timed(start);
    expect(app.libraryLocation.path).toBe(rig.defaultDir);
    expect(await app.libraryLocation.problem()).toEqual({ kind: 'missing', folder: link });
    expect(questions).toEqual([]);
  });
});
