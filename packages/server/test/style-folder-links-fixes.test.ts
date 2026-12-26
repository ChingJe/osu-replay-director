/**
 * The service of linked folders, against real temporary folders and a clock the test turns: what
 * a person saves while a version is put back, errors that wait a moment, a version that can
 * never be kept, links made at the same moment, and the files made of a version.
 */
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StyleFolderState } from '@ord/core';
import { framedPack, packPicture } from '../../../test-support/style-packs.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { DraftStore, StyleLinkService, checkStyleTarget, folderProblemText } from '../src/index.ts';
import { FolderLink } from '../src/style-folders/folder-link.ts';
import { OrdError } from '../src/errors.ts';
import { readStylePackArchive } from '../src/style-packs/archive.ts';
import { FakeLinkClock } from './link-clock.ts';
import { comboManifest, writeFramedFolder, writeStyleFiles } from './style-folder-helpers.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let clock: FakeLinkClock;
let drafts: DraftStore;
let service: StyleLinkService;

beforeEach(async () => {
  root = await makeTempRoot();
  clock = new FakeLinkClock();
  drafts = new DraftStore({
    folder: () => path.join(root, 'library', 'style-drafts'),
    warn: () => {},
  });
  service = new StyleLinkService({
    drafts,
    emit: () => {},
    clock,
    suspended: () => false,
    warn: () => {},
  });
});

afterEach(async () => {
  await service.close();
  await removeTempRoot(root);
});

const folder = (): string => path.join(root, 'mine');

/** Turns the clock on, in steps, until `condition` holds. */
async function reach(condition: () => boolean | Promise<boolean>, what: string): Promise<void> {
  await until(
    async () => {
      clock.advance(600);
      return condition();
    },
    { what, intervalMs: 5, timeoutMs: 30_000 },
  );
}

/** Turns the clock on by `ms`, in steps, letting the loops run between them. */
async function pass(ms: number): Promise<void> {
  const end = clock.time + ms;
  await reach(() => clock.time >= end, `${ms} ms to pass`);
}

async function link(type: 'combo' | null = 'combo'): Promise<StyleFolderState> {
  const outcome = await service.open(folder(), type);
  if (outcome.status !== 'linked') throw new Error(`Not linked: ${outcome.status}`);
  return outcome.state;
}

const latest = (id: string): StyleFolderState => service.stateOf(id);
const text = (name: string): Promise<string> =>
  readFile(path.join(folder(), ...name.split('/')), 'utf-8');

describe('a save made while a version is put back', () => {
  /** Two versions, the folder at the second, and the file name the first one lacks. */
  async function twoVersions(): Promise<StyleFolderState> {
    await writeFramedFolder(folder());
    const first = await link(null);
    await writeFramedFolder(folder(), { version: '1.0.2', side: 16 });
    await reach(() => latest(first.link).versions.length === 2, 'version 2');
    return first;
  }

  it('is not written over when style.json is saved after the fresh read, and becomes a version', async () => {
    const first = await twoVersions();
    const saved = (await text('style.json')).replace('1.0.2', '1.0.3');
    const picture = path.join(folder(), 'images', 'frame.png');
    // The save starts when the files of the version are taken from the drafts, after the fresh
    // read; whether the write sees it depends on how far the save has got by then.
    const directory = drafts.directory.bind(drafts);
    const saves: Promise<void>[] = [];
    let armed = true;
    drafts.directory = (sha256: string) => {
      if (armed) {
        armed = false;
        saves.push(writeFile(path.join(folder(), 'style.json'), saved));
      }
      return directory(sha256);
    };
    const answer = await service.useVersion(first.link, 1, false);
    // Read only once the save has been written whole (it empties the file before it writes).
    await Promise.all(saves);
    expect(saves).toHaveLength(1);
    if (answer.status === 'unsaved') {
      // The write saw the save, or its start, and left style.json as the person has it.
      expect(await text('style.json')).toBe(saved);
    } else {
      // The write came first and put the version back (its picture is the first version's); the
      // save then landed over it.
      expect(answer.status).toBe('done');
      expect(new Uint8Array(await readFile(picture))).toEqual(packPicture());
      expect(await text('style.json')).toBe(saved);
    }
    await reach(
      () => latest(first.link).versions.some((version) => version.number >= 3),
      'the save to be a version',
    );
    expect(await text('style.json')).toBe(saved);
  });

  it('keeps a picture saved after the fresh read, and answers unsaved or done', async () => {
    const first = await twoVersions();
    const extra = path.join(folder(), 'images', 'extra.png');
    const directory = drafts.directory.bind(drafts);
    const saves: Promise<void>[] = [];
    drafts.directory = (sha256: string) => {
      // Only the first call, the one that reads the files of the version to write.
      drafts.directory = directory;
      saves.push(writeFile(extra, packPicture(12)));
      return directory(sha256);
    };
    const answer = await service.useVersion(first.link, 1, false);
    await Promise.all(saves);
    expect(saves).toHaveLength(1);
    expect(['unsaved', 'done']).toContain(answer.status);
    expect(new Uint8Array(await readFile(extra))).toEqual(packPicture(12));
  });

  it('answers that nothing was written when the page leaves the project first', async () => {
    service.follow('abcdef123456', false);
    const first = await twoVersions();
    // The version is asked for, and before a step runs the page goes to another project.
    const pending = service.useVersion(first.link, 1, false);
    service.follow('fedcba654321', false);
    expect(await pending).toEqual({ status: 'notWritten' });
    expect(await text('style.json')).toContain('1.0.2');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is tried again when the folder cannot be read for a moment, and asked about when it stays so',
    async () => {
      const first = await twoVersions();
      const style = path.join(folder(), 'style.json');
      await chmod(style, 0o000);
      try {
        let settled = false;
        const answer = service.useVersion(first.link, 1, false).then((value) => {
          settled = true;
          return value;
        });
        await reach(() => settled, 'the person to be asked');
        expect(await answer).toEqual({ status: 'unsaved' });
      } finally {
        await chmod(style, 0o644);
      }
      // A lock that ends before the tries do: the first try fails, the folder is readable at the next.
      await chmod(style, 0o000);
      let answered = false;
      const answer = service.useVersion(first.link, 1, false).then((value) => {
        answered = true;
        return value;
      });
      await quietFor(100);
      await chmod(style, 0o644);
      await reach(() => answered, 'the answer');
      expect((await answer).status).toBe('done');
    },
  );
});

describe('errors that wait a moment', () => {
  it('shows no error for a picture saved before the style.json that names it', async () => {
    await writeFramedFolder(folder());
    const first = await link(null);
    await writeFile(path.join(folder(), 'images', 'next.png'), packPicture(12));
    await pass(1200);
    expect(latest(first.link).problems).toEqual([]);
    // The style.json that names it arrives within the two seconds: a version, and no error ever.
    const { manifest } = framedPack();
    const spec = manifest as unknown as {
      version: string;
      assets: Record<string, unknown>;
      root: object[];
    };
    spec.version = '1.0.2';
    spec.assets.next = { file: 'images/next.png', slice: [2, 2, 2, 2] };
    spec.root.push({ type: 'image', src: 'next', x: 0, y: 0, width: 10, height: 10 });
    await writeFile(path.join(folder(), 'style.json'), JSON.stringify(manifest, null, 2));
    await reach(() => latest(first.link).versions.length === 2, 'the version');
    await pass(5000);
    expect(latest(first.link).problems).toEqual([]);
  });

  it('shows the error once the folder has stood so for two seconds', async () => {
    await writeFramedFolder(folder());
    const first = await link(null);
    await writeFile(path.join(folder(), 'images', 'next.png'), packPicture(12));
    await reach(() => latest(first.link).problems.length > 0, 'the error');
    expect(latest(first.link).problems.join('\n')).toContain('images/next.png');
  });
});

describe('a version that can never be kept', () => {
  /** A style whose pictures and fonts pack to more than a style file may hold, with nothing else wrong. */
  async function writeLarge(): Promise<void> {
    const { manifest } = framedPack();
    const spec = manifest as unknown as {
      version: string;
      fonts: Record<string, unknown>;
      root: Record<string, unknown>[];
    };
    spec.version = '1.0.5';
    await rm(path.join(folder(), 'fonts', 'headline.woff2'));
    spec.fonts = {};
    for (let i = 0; i < 4; i++) {
      spec.fonts[`f${i}`] = {
        file: `fonts/f${i}.woff2`,
        family: `F${i}`,
        weight: 400,
        license: 'OFL-1.1',
      };
    }
    spec.root = [
      spec.root[0]!,
      ...[0, 1, 2, 3].map((i) => ({
        type: 'text',
        text: 'x',
        x: 0,
        y: 0,
        font: `f${i}`,
        size: 10,
      })),
    ];
    const font = (): Buffer =>
      Buffer.concat([Buffer.from('wOF2'), randomBytes(4 * 1024 * 1024 - 8)]);
    await mkdir(path.join(folder(), 'fonts'), { recursive: true });
    await writeFile(
      path.join(folder(), 'images', 'frame.png'),
      Buffer.concat([Buffer.from(packPicture()), randomBytes(7 * 1024 * 1024)]),
    );
    for (let i = 0; i < 4; i++)
      await writeFile(path.join(folder(), 'fonts', `f${i}.woff2`), font());
    await writeFile(path.join(folder(), 'style.json'), JSON.stringify(manifest, null, 2));
  }

  it('is told in plain words with the limit, once, and --style-check says the same', async () => {
    await writeFramedFolder(folder());
    const first = await link(null);
    await writeLarge();
    let keeps = 0;
    const keep = drafts.keep.bind(drafts);
    drafts.keep = (pack, place) => {
      keeps += 1;
      return keep(pack, place);
    };
    await reach(() => latest(first.link).problems.length > 0, 'the line');
    const [line] = latest(first.link).problems;
    expect(line).toMatch(/MB packed, and a style may take 20 MB at most/);
    expect(line).not.toContain('(file)');
    expect(latest(first.link).versions).toHaveLength(1);
    await pass(120_000);
    expect(keeps).toBe(0);
    const check = await checkStyleTarget(folder());
    expect(check.problems.map(folderProblemText).join('\n')).toMatch(/MB packed/);
  }, 120_000);
});

describe('the environment of a link', () => {
  function environment(keep: () => Promise<never>): FolderLink {
    const stub = { keep, directory: () => root } as unknown as DraftStore;
    return new FolderLink(folder(), stub);
  }

  it('tells a refusal of the same content from a failure that may pass', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const { readPack } = await import('./style-folder-helpers.ts');
    const pack = await readPack(folder());
    const refused = await environment(() =>
      Promise.reject(new OrdError('BAD_REQUEST', 'too big')),
    ).keep(pack);
    expect(refused).toEqual({ ok: false, message: 'too big', permanent: true });
    for (const error of [
      new OrdError('NO_SPACE', 'The drive ran out of space; the version was not kept.'),
      new OrdError('WRITE_FAILED', 'denied'),
      new Error('EBUSY'),
    ]) {
      const result = await environment(() => Promise.reject(error)).keep(pack);
      expect(result).toMatchObject({ ok: false, permanent: false });
    }
  });

  it('lets go of the versions the machine no longer lists', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const { readPack } = await import('./style-folder-helpers.ts');
    const pack = await readPack(folder());
    const env = new FolderLink(folder(), drafts);
    const first = await drafts.keep(pack, folder());
    env.adopt(first.id, first.sha256, pack);
    await expect(env.filesOf(first.id)).resolves.toBeInstanceOf(Map);
    env.retain([]);
    await expect(env.filesOf(first.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('links made and ended', () => {
  it('makes one link of a folder that two calls open at the same moment', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const [a, b] = await Promise.all([
      service.open(folder(), 'combo'),
      service.open(folder(), 'combo'),
    ]);
    expect(service.states()).toHaveLength(1);
    expect(a.status === 'linked' && b.status === 'linked' && a.state.link === b.state.link).toBe(
      true,
    );
    // Asked for another type at the same moment, it is the other's wrong type, not a second link.
    const [c, d] = await Promise.all([
      service.open(folder(), 'combo'),
      service.open(folder(), 'pp'),
    ]);
    expect(c.status).toBe('linked');
    expect(d.status).toBe('wrongType');
    expect(service.states()).toHaveLength(1);
  });

  it('does not undo the project the page follows while the links of the old library are being ended', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    await service.offer(first.link);
    const ending = service.endAll();
    service.follow('abcdef123456', false);
    await ending;
    await writeStyleFiles(path.join(root, 'other'), comboManifest(2));
    const other = await service.open(path.join(root, 'other'), 'combo');
    if (other.status !== 'linked') throw new Error('not linked');
    expect(service.follow('abcdef123456', false).map((state) => state.link)).toEqual([
      other.state.link,
    ]);
  });

  it('waits for its project when the page went to another while the folder was being linked', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow('abcdef123456', false);
    const linking = service.open(folder(), 'combo');
    // The page leaves the project before the folder has been read.
    service.follow('fedcba654321', false);
    const outcome = await linking;
    if (outcome.status !== 'linked') throw new Error('not linked');
    expect(service.states()).toEqual([]);
    await writeStyleFiles(folder(), comboManifest(2));
    await pass(20_000);
    expect(service.stateOf(outcome.state.link).versions).toHaveLength(1);
    // Back in its project it is watched, and what changed meanwhile is a version.
    expect(service.follow('abcdef123456', false).map((state) => state.link)).toEqual([
      outcome.state.link,
    ]);
    await reach(() => latest(outcome.state.link).versions.length === 2, 'the version');
  });

  it('goes with the project when the project gets its file while the folder is being linked', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow(null, false);
    const linking = service.open(folder(), 'combo');
    // The project the page has open gets its file before the folder has been read.
    service.follow('abcdef123456', true);
    const outcome = await linking;
    if (outcome.status !== 'linked') throw new Error('not linked');
    expect(service.states().map((state) => state.link)).toEqual([outcome.state.link]);
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(outcome.state.link).versions.length === 2, 'the version');
  });

  it.each([1, 2, 5])(
    'makes one link of a folder opened again right after its project got its file (%i ms)',
    async (ms) => {
      await writeStyleFiles(folder(), comboManifest(1));
      service.follow(null, false);
      const first = service.open(folder(), 'combo');
      await quietFor(ms);
      service.follow('abcdef123456', true);
      const second = service.open(folder(), 'combo');
      const [a, b] = await Promise.all([first, second]);
      if (a.status !== 'linked' || b.status !== 'linked') throw new Error('not linked');
      expect(b.state.link).toBe(a.state.link);
      expect(service.states().map((state) => state.link)).toEqual([a.state.link]);
    },
  );

  it('links nothing for a project with no file that the page left while the folder was read', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow(null, false);
    const linking = service.open(folder(), 'combo');
    service.follow('abcdef123456', false);
    expect(await linking).toEqual({ status: 'cancelled' });
    expect(service.follow(null, false)).toEqual([]);
    // Opened in another project with no file, it is a link of its own, watched.
    const state = await link();
    expect(service.states().map(({ link }) => link)).toEqual([state.link]);
    await writeStyleFiles(folder(), comboManifest(2));
    await reach(() => latest(state.link).versions.length === 2, 'the version');
  });

  it('links nothing for a project with no file left for another with no file', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow(null, false);
    const linking = service.open(folder(), 'combo');
    service.follow(null, false);
    expect(await linking).toEqual({ status: 'cancelled' });
    expect(service.states()).toEqual([]);
  });

  it('links the folder opened again in the next project with no file, while the first is read', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow(null, false);
    const left = service.open(folder(), 'combo');
    await new Promise((resolve) => setImmediate(resolve));
    service.follow(null, false);
    const opened = await service.open(folder(), 'combo');
    expect(await left).toEqual({ status: 'cancelled' });
    if (opened.status !== 'linked') throw new Error(`not linked: ${opened.status}`);
    expect(service.states().map(({ link }) => link)).toEqual([opened.state.link]);
  });

  it('stays with its project when the page goes on from another project as a third', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    service.follow('abcdef123456', false);
    const linking = service.open(folder(), 'combo');
    service.follow('fedcba654321', false);
    service.follow('aaaaaaaaaaaa', true);
    const outcome = await linking;
    if (outcome.status !== 'linked') throw new Error('not linked');
    expect(service.states()).toEqual([]);
    expect(service.follow('abcdef123456', false).map(({ link }) => link)).toEqual([
      outcome.state.link,
    ]);
  });

  it('gives every link an id of its own that cannot be guessed from the others', async () => {
    const ids = new Set<string>();
    for (let n = 0; n < 12; n++) {
      const place = path.join(root, `folder-${n}`);
      await writeStyleFiles(place, comboManifest(n));
      const outcome = await service.open(place, 'combo');
      if (outcome.status !== 'linked') throw new Error('not linked');
      expect(outcome.state.link).toMatch(/^[0-9a-f]{32}$/);
      ids.add(outcome.state.link);
    }
    expect(ids.size).toBe(12);
    // Not made of a few digits: the ids share no long run.
    const [first, second] = [...ids];
    expect(first!.slice(0, 16)).not.toBe(second!.slice(0, 16));
  });

  it('says a folder that is not there is not there', async () => {
    await expect(service.open(path.join(root, 'nowhere'), 'combo')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'That folder is not there.',
    });
  });

  it('names a folder reached through a link by the folder it is, and watches that', async (context) => {
    await writeStyleFiles(folder(), comboManifest(1));
    const alias = path.join(root, 'alias');
    try {
      await symlink(folder(), alias, 'dir');
    } catch {
      context.skip('needs the right to make a link');
    }
    const outcome = await service.open(alias, 'combo');
    expect(outcome.status === 'linked' && outcome.state.name).toBe('mine');
  });
});

describe('the file made of a version', () => {
  it('can have the longest name a file can have', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const name = `${'譜'.repeat(81)}.ordstyle`;
    await service.saveVersion(first.link, path.join(root, name));
    expect(await readdir(root)).toContain(name);
  });

  it('replaces a file that is there, as the save dialog lets the person do, and leaves no scratch file', async () => {
    await writeStyleFiles(folder(), comboManifest(1));
    const first = await link();
    const file = path.join(root, 'saved.ordstyle');
    await writeFile(file, 'an older file');
    await service.saveVersion(first.link, file);
    await service.saveVersion(first.link, file);
    const read = await readStylePackArchive(file, null);
    expect(read.ok).toBe(true);
    expect((await readdir(root)).filter((name) => name.includes('.ord-tmp-'))).toEqual([]);
  });
});
