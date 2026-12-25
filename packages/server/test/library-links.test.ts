import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { LinkWait } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeStableInstall } from '../../../test-support/stable-install.ts';
import { moveFolder } from '../../../test-support/move-folder.ts';
import type { AppServices } from '../src/app-services.ts';
import type { LinkQuestion } from '../src/library/library-entry.ts';
import { autoStableFolder, makeTempRoot, removeTempRoot } from './helpers.ts';
import { LibraryRig, namesIn } from './library-rig.ts';

const drive = vi.hoisted(() => ({
  root: null as string | null,
  /** Links that lead there: a call on one asks the drive too, but for `lstat`. */
  links: [] as string[],
  /** Null: the answer comes at `wakesAt` (of `performance.now()`), or never. */
  code: 'EISDIR' as string | null,
  wakesAt: null as number | null,
  calls: ['realpath'],
  waiting: new Set<string>(),
  /** What waits for the drive goes on. */
  release: [] as (() => void)[],
}));
const EVERY_CALL = ['stat', 'lstat', 'realpath', 'readFile', 'readdir'];
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  type Call = (target: unknown, ...rest: unknown[]) => Promise<unknown>;
  const guarded = Object.fromEntries(
    (['stat', 'lstat', 'realpath', 'readFile', 'readdir'] as const).map((name) => {
      const call: Call = (target, ...rest) => {
        const { root, links, code, calls } = drive;
        const at = String(target);
        const followed = name !== 'lstat' && links.some((link) => at.startsWith(link));
        if (root === null || !calls.includes(name) || !(followed || at.startsWith(root))) {
          return (actual[name] as unknown as Call)(target, ...rest);
        }
        if (code === null) {
          if (drive.wakesAt !== null && performance.now() >= drive.wakesAt) {
            return (actual[name] as unknown as Call)(target, ...rest);
          }
          drive.waiting.add(at);
          return new Promise<void>((resolve) => drive.release.push(resolve)).then(() => {
            drive.waiting.delete(at);
            return (actual[name] as unknown as Call)(target, ...rest);
          });
        }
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
  vi.useRealTimers();
  Object.assign(drive, {
    root: null,
    links: [],
    code: 'EISDIR',
    wakesAt: null,
    calls: ['realpath'],
  });
  drive.waiting.clear();
  goOn();
  await Promise.all(opened.map((app) => app.close()));
  vi.unstubAllEnvs();
  await removeTempRoot(rig.root);
});

const goOn = () => {
  for (const resolve of drive.release.splice(0)) resolve();
};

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
    await moveFolder(rig.chosen, `${rig.chosen} away`);
    const app = await start();
    await moveFolder(`${rig.chosen} away`, rig.chosen);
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
    await moveFolder(songs, `${songs} away`);
    await mkdir(songs);
    answer = async () => {
      await rm(autoStableFolder(rig.home), { recursive: true });
      await moveFolder(osu, autoStableFolder(rig.home));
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
      calls: EVERY_CALL,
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
});

describe('a link to a drive that is slow to answer', () => {
  const NEVER = null;
  // Far from a second 30 s: the clock also runs while other files are read.
  const ONE_WAIT_MS = 40_000;

  const slowLink = async (...link: Parameters<LibraryRig['link']>): Promise<string> => {
    const place = await rig.link(...link);
    drive.links.push(place);
    return place;
  };
  const started = async () => {
    await start();
  };

  /** The time that passes for `work` while the drive of `disk` wakes after `wakesAfterMs`. */
  async function timed<T>(
    work: () => Promise<T>,
    wakesAfterMs: number | null,
  ): Promise<{ result: PromiseSettledResult<T>; tookMs: number }> {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const before = performance.now();
    Object.assign(drive, {
      root: path.dirname(disk),
      code: null,
      wakesAt: wakesAfterMs === null ? null : before + wakesAfterMs,
      calls: EVERY_CALL,
    });
    let settled = false;
    const all = Promise.allSettled([work()]).finally(() => (settled = true));
    while (!settled) {
      for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
      if (!settled && drive.waiting.size > 0 && vi.getTimerCount() > 0) {
        await vi.advanceTimersByTimeAsync(10);
      }
      if (drive.wakesAt !== null && performance.now() >= drive.wakesAt) {
        // The real clock, which is behind this one, must not put it to sleep again.
        drive.wakesAt = 0;
        goOn();
      }
    }
    const tookMs = performance.now() - before;
    vi.useRealTimers();
    return { result: (await all)[0], tookMs };
  }

  it.each([4000, 10_000])('opens the library when it answers after %i ms', async (wakes) => {
    await slowLink('songs', disk);
    await rig.choose({ linkedFolders: [disk] });
    const { result, tookMs } = await timed(started, wakes);
    expect(result.status).toBe('fulfilled');
    expect(opened[0]!.libraryLocation.path).toBe(rig.chosen);
    expect(await opened[0]!.libraryLocation.problem()).toBeNull();
    expect(questions).toEqual([]);
    expect(tookMs).toBeGreaterThanOrEqual(wakes);
    expect(tookMs).toBeLessThan(wakes + 1000);
  });

  it('opens the default library too, once it answers', async () => {
    await rig.makeLibrary(rig.defaultDir);
    await slowLink('songs', disk, rig.defaultDir);
    await rig.writeSettings('app-settings.json', { linkedFolders: [disk] });
    const { result, tookMs } = await timed(started, 4000);
    expect(result.status).toBe('fulfilled');
    expect(questions).toEqual([]);
    expect(tookMs).toBeLessThan(5000);
  });

  it('says that it did not answer after 30 s, and asks once more for each try', async () => {
    const link = await slowLink('songs', disk);
    await slowLink('skins', path.join(path.dirname(disk), 'Skins'));
    await rig.choose({ linkedFolders: [disk] });
    const { tookMs } = await timed(started, NEVER);
    const { libraryLocation } = opened[0]!;
    expect(libraryLocation.path).toBe(rig.defaultDir);
    expect(tookMs).toBeGreaterThanOrEqual(30_000);
    expect(tookMs).toBeLessThan(ONE_WAIT_MS);
    expect([...drive.waiting].map((each) => path.basename(each)).sort()).toEqual([
      'skins',
      'songs',
    ]);
    const asked = await timed(() => libraryLocation.problem(), NEVER);
    expect(asked.result).toMatchObject({ value: { kind: 'noAnswer', folder: link } });
    expect(asked.tookMs).toBeLessThan(30_000);
    const again = await timed(async () => {
      await libraryLocation.problem(true);
      await libraryLocation.openChosen();
    }, NEVER);
    expect(again.result).toMatchObject({
      reason: { code: 'WRITE_FAILED', message: expect.stringContaining('does not answer') },
    });
    expect(again.tookMs).toBeLessThan(ONE_WAIT_MS);
    goOn();
    const awake = await timed(() => libraryLocation.openChosen(), 0);
    expect(awake.result).toMatchObject({ reason: { code: 'NOT_FOUND' } });
    await mkdir(path.join(path.dirname(disk), 'Skins'));
    answer = true;
    expect(await libraryLocation.openChosen()).toMatchObject({ path: rig.chosen });
    expect(questions).toHaveLength(1);
    expect(questions[0]!.links.map(({ name }) => name)).toEqual(['skins']);
  });

  it('counts as away when it stops answering while the library is open', async () => {
    const link = await slowLink('projects', disk);
    await rig.choose({ linkedFolders: [disk] });
    const { libraryLocation } = await start();
    expect(await libraryLocation.problem()).toBeNull();
    const { result } = await timed(() => libraryLocation.problem(), NEVER);
    expect(result).toMatchObject({ value: { kind: 'folderAway', folder: link, away: [link] } });
  });

  it('does not start with the default library on it, and says why', async () => {
    await rig.makeLibrary(rig.defaultDir);
    await slowLink('songs', disk, rig.defaultDir);
    const { result } = await timed(started, NEVER);
    expect(result).toMatchObject({
      reason: {
        code: 'WRITE_FAILED',
        message: expect.stringMatching(/did not answer .*replace the link with a folder/),
      },
    });
  });

  it.each(['assets', 'projects', 'layout-presets', 'style-drafts'])(
    'does not open the library without its %s',
    async (name) => {
      const link = await slowLink(name, disk);
      await rig.choose({ linkedFolders: [disk] });
      const { tookMs } = await timed(started, NEVER);
      const { libraryLocation } = opened[0]!;
      expect(libraryLocation.path).toBe(rig.defaultDir);
      expect(await libraryLocation.problem()).toEqual({ kind: 'noAnswer', folder: link });
      expect(tookMs).toBeLessThan(ONE_WAIT_MS);
    },
  );

  it('asks a drive that does not answer nothing more, however many links lead there', async () => {
    const links: string[] = [];
    for (const name of ['assets', 'projects', 'layout-presets']) {
      const place = path.join(path.dirname(disk), name);
      await mkdir(place);
      links.push(await slowLink(name, place));
    }
    await rig.choose();
    await timed(started, NEVER);
    expect(opened[0]!.libraryLocation.path).toBe(rig.defaultDir);
    // The third waits for its turn.
    expect(drive.waiting.size).toBe(2);
    expect(links).toEqual(expect.arrayContaining([...drive.waiting]));
  });

  describe('while the start waits for it', () => {
    const linkWaits = async (
      wakesAfterMs: number,
    ): Promise<{ wait: LinkWait | null; at: number }[]> => {
      const waits: { wait: LinkWait | null; at: number }[] = [];
      let before = 0;
      const open = async () => {
        before = performance.now();
        await start({
          emit: (event, payload) => {
            if (event !== 'library.linkWait') return;
            const { wait } = payload as { wait: LinkWait | null };
            waits.push({ wait, at: performance.now() - before });
          },
        });
      };
      await timed(open, wakesAfterMs);
      return waits;
    };

    it('says so after 3 s, and no more once it answered', async () => {
      await slowLink('songs', disk);
      await rig.choose({ linkedFolders: [disk] });
      const waits = await linkWaits(10_000);
      expect(waits.map(({ wait }) => wait)).toEqual([{ name: 'songs', place: disk }, null]);
      expect(waits[0]!.at).toBeGreaterThanOrEqual(3000);
      expect(waits[0]!.at).toBeLessThan(4000);
      expect(waits[1]!.at).toBeGreaterThanOrEqual(10_000);
    });

    it('says nothing about a drive that answers sooner', async () => {
      await slowLink('songs', disk);
      await rig.choose({ linkedFolders: [disk] });
      expect(await linkWaits(2000)).toEqual([]);
    });
  });
});

describe('an answer while the file that names the library is damaged', () => {
  const damage = async () => {
    await rig.choose();
    await writeFile(rig.settingsFile('app-settings.json'), '{"half');
  };

  it('is kept once that library is chosen again', async () => {
    await damage();
    await rig.link('songs', disk);
    const { libraryLocation } = await start();
    await libraryLocation.use(rig.chosen);
    expect((await start()).libraryLocation.path).toBe(rig.chosen);
    expect(questions).toHaveLength(1);
  });

  it('is kept once the library is reset to the default one', async () => {
    await rig.makeLibrary(rig.defaultDir);
    await rig.link('songs', disk, rig.defaultDir);
    await damage();
    const { libraryLocation } = await start();
    await libraryLocation.resetLocation();
    await start();
    expect(questions).toHaveLength(1);
  });
});
