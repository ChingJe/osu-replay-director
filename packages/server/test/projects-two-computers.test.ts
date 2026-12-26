/**
 * A library on a drive two computers share: each computer's app is a store of its own on the same
 * folder, and a save does not write over what the other wrote since this one last read or wrote the file.
 */
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProjectMeta } from '@ord/core';
import { ProjectStore } from '../src/projects/store.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

const ID = 'aaaaaaaaaaaa';
const META: ProjectMeta = {
  name: 'Final cut',
  plays: [{ kind: 'replay', hash: 'a'.repeat(32) }],
  title: 'Artist - Song [Hard]',
  subtitle: 'Replay by Someone',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 1,
};

let root: string;
let library: string;

beforeEach(async () => {
  root = await makeTempRoot();
  library = path.join(root, 'library');
  await mkdir(library);
});
afterEach(() => removeTempRoot(root));

/** The app of one computer, on the library folder `folder()` gives. */
const computer = (folder = () => library): ProjectStore =>
  new ProjectStore(
    () => path.join(folder(), 'projects'),
    () => {},
  );

const fileOf = (id = ID): string => path.join(library, 'projects', `${id}.json`);
const bytesOf = (id = ID): Promise<Buffer> => readFile(fileOf(id));

/** Opens the project as the studio does, to edit it. */
async function open(store: ProjectStore, id = ID): Promise<void> {
  expect(await store.get(id)).toMatchObject({ status: 'ok' });
}

/** Sets the time the file was saved last to `seconds` (a whole second, as FAT keeps it). */
const setTime = (seconds: number): Promise<void> => utimes(fileOf(), seconds, seconds);

// The two write texts of other lengths in these tests: a file's time moves on only every few
// milliseconds, and a file of the same size and time counts as unchanged.
const CHANGED = { code: 'CHANGED_ELSEWHERE' };

describe('two computers on one library', () => {
  it('refuses a save over what the other wrote, which stays byte for byte', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 'first' }, true);
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false);
    const written = await bytesOf();
    await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
    expect(await bytesOf()).toEqual(written);
    // Still refused: a refusal does not take the file as seen.
    await expect(a.save(ID, META, { edit: 'on a' }, false, true)).rejects.toMatchObject(CHANGED);
    expect(await bytesOf()).toEqual(written);
    // Opened again, it is what the computer goes on from.
    await open(a);
    await a.save(ID, META, { edit: 'on a' }, false);
    expect(await a.get(ID)).toMatchObject({ project: { edit: 'on a' } });
  });

  it('lets both go on, open at the same time, each refused once the other wrote', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { n: 0 }, true);
    await open(b);
    for (let round = 1; round <= 3; round++) {
      await a.save(ID, META, { n: round, by: 'a' }, false);
      await expect(b.save(ID, META, { n: round, by: 'the other' }, false)).rejects.toMatchObject(
        CHANGED,
      );
      expect(await a.get(ID, true)).toMatchObject({ project: { n: round, by: 'a' } });
      // B opens what A wrote and saves on it; now A is behind.
      await open(b);
      await b.save(ID, META, { n: round, by: 'the other' }, false);
      await expect(a.save(ID, META, { n: round + 1, by: 'a' }, false)).rejects.toMatchObject(
        CHANGED,
      );
      await open(a);
    }
    expect(await a.get(ID, true)).toMatchObject({ project: { n: 3, by: 'the other' } });
  });

  it('takes a file of a newer version as changed, and leaves it as it is', async () => {
    const a = computer();
    await a.save(ID, META, {}, true);
    const newer = `{"format":"osu-replay-director/project","version":3,"id":"${ID}","meta":{},"project":\n{}}\n`;
    await writeFile(fileOf(), newer);
    await expect(a.save(ID, META, { edit: 1 }, false)).rejects.toMatchObject(CHANGED);
    await expect(a.save(ID, META, { edit: 1 }, false, true)).rejects.toMatchObject(CHANGED);
    expect(await readFile(fileOf(), 'utf-8')).toBe(newer);
  });

  it('writes over a file the other only renamed, keeping that name, and still catches a later change', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 1 }, true);
    for (const name of ['Final cut for B', 'Final cat']) {
      await b.rename(ID, name);
      await a.save(ID, META, { edit: name }, false);
      expect(await a.get(ID)).toMatchObject({ meta: { name }, project: { edit: name } });
    }
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false);
    await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
  });

  it('writes over the same text with only another time, coarse or moved, and still catches a later change', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 1 }, true);
    // A clock two hours off, a time cut to whole seconds, and a copy with the same text.
    for (const seconds of [Math.floor(Date.now() / 1000) + 7200, 1_700_000_000, 1_700_000_002]) {
      await setTime(seconds);
      await a.save(ID, META, { edit: seconds }, false);
      await open(b);
      const text = await bytesOf();
      await writeFile(fileOf(), text);
      await setTime(seconds);
      await a.save(ID, META, { edit: seconds + 1 }, false);
    }
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false);
    await setTime(1_700_000_004);
    await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
  });

  it('writes over another text of the same size and time (the limit of a FAT drive), but not of another time', async () => {
    const a = computer();
    await a.save(ID, META, { edit: 'aaaa' }, true);
    await setTime(1_700_000_000);
    await open(a);
    const theirs = (await readFile(fileOf(), 'utf-8')).replace('aaaa', 'bbbb');
    await writeFile(fileOf(), theirs);
    await setTime(1_700_000_000);
    await a.save(ID, META, { edit: 'mine' }, false);
    expect(await a.get(ID, true)).toMatchObject({ project: { edit: 'mine' } });
    await open(a);
    await writeFile(fileOf(), (await readFile(fileOf(), 'utf-8')).replace('mine', 'them'));
    await setTime(1_700_000_002);
    await expect(a.save(ID, META, { edit: 'again' }, false)).rejects.toMatchObject(CHANGED);
  });

  it('keeps a body written elsewhere a change after this computer renames the file', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 1 }, true);
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false);
    await a.rename(ID, 'Renamed on A');
    await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
    expect(await a.get(ID, true)).toMatchObject({
      meta: { name: 'Renamed on A' },
      project: { edit: 'on the other' },
    });
  });

  it('catches a change made while the library folder was away, and only that', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 1 }, true);
    const away = path.join(root, 'away');
    for (const changed of [false, true]) {
      await rename(library, away);
      await expect(a.save(ID, META, { edit: 'while away' }, false)).rejects.toMatchObject({
        code: 'FOLDER_UNREACHABLE',
      });
      await rename(away, library);
      if (changed) {
        await open(b);
        await b.save(ID, META, { edit: 'on the other' }, false);
        await expect(a.save(ID, META, { edit: 'back' }, false)).rejects.toMatchObject(CHANGED);
        expect(await b.get(ID, true)).toMatchObject({ project: { edit: 'on the other' } });
      } else {
        await a.save(ID, META, { edit: 'back' }, false);
        expect(await a.get(ID, true)).toMatchObject({ project: { edit: 'back' } });
      }
    }
  });
});

describe('a file set aside for a project made again', () => {
  const NEWER = `{"format":"osu-replay-director/project","version":3,"id":"${ID}","meta":{},"project":\n{}}\n`;

  it.each([
    [
      'saved by the other',
      (b: ProjectStore) => open(b).then(() => b.save(ID, META, { edit: 'on the other' }, false)),
    ],
    ['written by a newer version', () => writeFile(fileOf(), NEWER)],
  ])(
    'is refused as changed elsewhere when %s since, and stays byte for byte',
    async (_name, change) => {
      const a = computer();
      const b = computer();
      await a.save(ID, META, { edit: 1 }, true);
      await open(a);
      await change(b);
      const written = await bytesOf();
      await expect(a.setAside(ID)).rejects.toMatchObject(CHANGED);
      expect(await bytesOf()).toEqual(written);
      expect(await readdir(path.join(library, 'projects'))).toEqual([`${ID}.json`]);
    },
  );

  it('is set aside as ever when unchanged, unread or not a project, and null when not there', async () => {
    const a = computer();
    await a.save(ID, META, { edit: 1 }, true);
    await open(a);
    expect(await a.setAside(ID)).toBe(`${ID}.json.damaged`);
    expect(await a.setAside(ID)).toBeNull();
    await a.save(ID, META, { edit: 'unread' }, true);
    expect(await computer().setAside(ID)).toBe(`${ID}.json.damaged-2`);
    await writeFile(fileOf(), 'not a project');
    expect(await computer().setAside(ID)).toBe(`${ID}.json.damaged-3`);
  });

  it.each([
    ['set aside', (a: ProjectStore) => a.setAside(ID)],
    ['deleted', (a: ProjectStore) => a.delete(ID, (file) => rename(file, `${file}.trash`))],
    [
      'set aside as damaged when it was opened',
      async (a: ProjectStore) => {
        await writeFile(fileOf(), 'not a project');
        expect(await a.get(ID)).toEqual({ status: 'damaged' });
      },
    ],
  ])(
    'is changed elsewhere when another file is there after it was %s, and stays byte for byte',
    async (_, remove) => {
      for (const read of [true, false]) {
        await computer().save(ID, META, { edit: 1 }, true);
        const a = computer();
        if (read) await open(a);
        await remove(a);
        await computer().save(ID, META, { edit: 'on the other' }, true);
        const written = await bytesOf();
        await expect(a.setAside(ID)).rejects.toMatchObject(CHANGED);
        for (const create of [true, false]) {
          await expect(a.save(ID, META, { edit: 'on a' }, create)).rejects.toMatchObject(CHANGED);
        }
        expect(await bytesOf()).toEqual(written);
        expect(await readdir(path.join(library, 'projects'))).not.toContain(`${ID}.json.damaged-2`);
        // Opened, it is what the computer goes on from.
        await open(a);
        await a.save(ID, META, { edit: 'on a' }, false);
        await rm(path.join(library, 'projects'), { recursive: true });
      }
    },
  );
});

describe('a file read while it is away or of a newer version', () => {
  const NEWER = `{"format":"osu-replay-director/project","version":3,"id":"${ID}","meta":{},"project":\n{}}\n`;

  it.each([
    ['not there', 'to edit', () => rm(fileOf()), { status: 'missing' }, false],
    ['not there', 'to peek', () => rm(fileOf()), { status: 'missing' }, true],
    ['of a newer version', 'to edit', () => writeFile(fileOf(), NEWER), { status: 'newer' }, false],
    ['of a newer version', 'to peek', () => writeFile(fileOf(), NEWER), { status: 'newer' }, true],
  ])(
    'still refuses a save over the other’s file when it was %s, read %s',
    async (_, _how, away, answer, peek) => {
      const a = computer();
      await a.save(ID, META, { edit: 1 }, true);
      await open(a);
      await away();
      expect(await a.get(ID, peek)).toEqual(answer);
      await rm(fileOf(), { force: true });
      await computer().save(ID, META, { edit: 'on the other' }, true);
      const written = await bytesOf();
      await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
      expect(await bytesOf()).toEqual(written);
    },
  );
});

describe('one computer', () => {
  it('saves as ever after saves, a rename, a measure, an upgrade and a move, and still catches a change elsewhere', async () => {
    let folder = library;
    const a = computer(() => folder);
    const b = computer();
    const v1Project = { old: true };
    await mkdir(path.join(library, 'projects'), { recursive: true });
    await writeFile(
      fileOf(),
      `${JSON.stringify({ format: 'osu-replay-director/project', version: 1, id: ID, meta: META }).slice(0, -1)},"project":\n${JSON.stringify(v1Project)}}\n`,
    );
    await open(a);
    // The page writes back what it upgraded, keeping the time: no edit of the user's.
    await a.save(ID, META, { upgraded: true }, false, true);
    expect(await readdir(path.join(library, 'projects'))).toEqual([
      `${ID}.json`,
      `${ID}.json.v1-backup`,
    ]);
    for (let n = 0; n < 3; n++) await a.save(ID, META, { edit: n }, false);
    await a.rename(ID, 'Renamed');
    await a.save(ID, META, { edit: 'after rename' }, false);
    await a.save(ID, META, { edit: 'after rename', loudness: -14 }, false, true);
    await a.save(ID, META, { edit: 'after measure' }, false);
    const moved = path.join(root, 'moved');
    await cp(library, moved, { recursive: true });
    folder = moved;
    await a.save(ID, META, { edit: 'after move' }, false);
    expect(await a.get(ID, true)).toMatchObject({
      meta: { name: 'Renamed' },
      project: { edit: 'after move' },
    });
    expect(await readdir(path.join(moved, 'projects'))).toEqual([
      `${ID}.json`,
      `${ID}.json.v1-backup`,
    ]);
    const other = computer(() => moved);
    await open(other);
    await other.save(ID, META, { edit: 'on the other' }, false);
    await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
    // Back on the folder it was moved from, the older text there is not what A wrote last either.
    folder = library;
    await expect(a.save(ID, META, { edit: 'on a' }, false)).rejects.toMatchObject(CHANGED);
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false);
    await open(a);
    await a.save(ID, META, { edit: 'on a' }, false);
    expect(await b.get(ID, true)).toMatchObject({ project: { edit: 'on a' } });
  });

  it('keeps the time a measure is saved with, and its next save still catches a change elsewhere', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 1 }, true);
    await setTime(1_700_000_000);
    await open(a);
    await a.save(ID, META, { edit: 1, loudness: -14 }, false, true);
    expect(Math.floor((await stat(fileOf())).mtimeMs / 1000)).toBe(1_700_000_000);
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false, true);
    await expect(a.save(ID, META, { edit: 2 }, false)).rejects.toMatchObject(CHANGED);
  });

  it('writes a file it never read as ever (another program put it there)', async () => {
    const a = computer();
    const b = computer();
    await b.save(ID, META, { edit: 'on the other' }, true);
    await a.save(ID, META, { edit: 'on a' }, false);
    expect(await a.get(ID, true)).toMatchObject({ project: { edit: 'on a' } });
    await open(b);
    await b.save(ID, META, { edit: 'on the other again' }, false);
    await expect(a.save(ID, META, { edit: 'on a again' }, false)).rejects.toMatchObject(CHANGED);
  });

  it('takes no look that is not to edit (an export, the window that draws) as what the file is', async () => {
    const a = computer();
    const b = computer();
    await a.save(ID, META, { edit: 1 }, true);
    await open(b);
    await b.save(ID, META, { edit: 'on the other' }, false);
    expect(await a.get(ID, true)).toMatchObject({ project: { edit: 'on the other' } });
    await a.list();
    await expect(a.save(ID, META, { edit: 2 }, false)).rejects.toMatchObject(CHANGED);
  });
});
