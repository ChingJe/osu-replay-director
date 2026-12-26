import * as fs from 'node:fs';
import { writeFileSync as importedWriteFileSync } from 'node:fs';
import { open as importedOpen, writeFile as importedWriteFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { comparablePath, trapWrites, type WriteTrap } from '../../../test-support/write-trap.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** What a write below the trapped folder may be called, whichever form of the call is used. */
interface Case {
  readonly name: string;
  /** The operations the trap must record, in order. */
  readonly operations: readonly string[];
  readonly run: (folder: string) => void | Promise<void>;
}

const cb =
  <T>(call: (done: (error: Error | null, value?: T) => void) => void) =>
  () =>
    new Promise<void>((resolve) => {
      // The call's own failure is not the point; that it was recorded is.
      call(() => resolve());
    });

/**
 * Runs `step`; a call that fails was still recorded, and the trap records before the call runs.
 * A symlink without the privilege and a `futimes` on a read-only descriptor (Windows refuses it
 * with EPERM) fail that way.
 */
async function attempt(step: () => unknown): Promise<void> {
  try {
    await step();
  } catch {
    // see above
  }
}

const file = (folder: string, name = 'file.txt'): string => path.join(folder, name);

const WRITES: readonly Case[] = [
  {
    name: 'openSync for writing',
    operations: ['open'],
    run: (f) => void fs.closeSync(fs.openSync(file(f), 'w')),
  },
  {
    name: 'openSync for read and write',
    operations: ['open'],
    run: (f) => void fs.closeSync(fs.openSync(file(f), 'r+')),
  },
  {
    name: 'openSync for appending',
    operations: ['open'],
    run: (f) => void fs.closeSync(fs.openSync(file(f), 'a')),
  },
  {
    name: 'openSync with numeric write flags',
    operations: ['open'],
    run: (f) => void fs.closeSync(fs.openSync(file(f), fs.constants.O_WRONLY)),
  },
  {
    name: 'open with a callback',
    operations: ['open'],
    run: (f) =>
      cb((done) => fs.open(file(f), 'w', (e, fd) => (e ? done(e) : fs.close(fd, done))))(),
  },
  {
    name: 'fs/promises open',
    operations: ['open'],
    run: async (f) => void (await (await importedOpen(file(f), 'w')).close()),
  },
  { name: 'writeFileSync', operations: ['writeFile'], run: (f) => fs.writeFileSync(file(f), 'x') },
  {
    name: 'writeFile with a callback',
    operations: ['writeFile'],
    run: (f) => cb((d) => fs.writeFile(file(f), 'x', d))(),
  },
  {
    name: 'fs/promises writeFile',
    operations: ['writeFile'],
    run: (f) => importedWriteFile(file(f), 'x'),
  },
  {
    name: 'appendFileSync',
    operations: ['appendFile'],
    run: (f) => fs.appendFileSync(file(f), 'x'),
  },
  {
    name: 'appendFile with a callback',
    operations: ['appendFile'],
    run: (f) => cb((d) => fs.appendFile(file(f), 'x', d))(),
  },
  {
    name: 'fs/promises appendFile',
    operations: ['appendFile'],
    run: (f) => fs.promises.appendFile(file(f), 'x'),
  },
  { name: 'mkdirSync', operations: ['mkdir'], run: (f) => void fs.mkdirSync(file(f, 'new')) },
  {
    name: 'mkdir with a callback',
    operations: ['mkdir'],
    run: (f) => cb((d) => fs.mkdir(file(f, 'new'), d))(),
  },
  {
    name: 'fs/promises mkdir',
    operations: ['mkdir'],
    run: (f) => void fs.promises.mkdir(file(f, 'new')),
  },
  {
    name: 'mkdtempSync',
    operations: ['mkdtemp'],
    run: (f) => void fs.mkdtempSync(file(f, 'tmp-')),
  },
  {
    name: 'renameSync (both names)',
    operations: ['rename', 'rename'],
    run: (f) => fs.renameSync(file(f), file(f, 'moved.txt')),
  },
  {
    name: 'fs/promises rename',
    operations: ['rename', 'rename'],
    run: (f) => fs.promises.rename(file(f), file(f, 'moved.txt')),
  },
  {
    name: 'rename out of the folder',
    operations: ['rename'],
    run: (f) => attempt(() => fs.renameSync(file(f), path.join(f, '..', 'elsewhere.txt'))),
  },
  { name: 'rmSync', operations: ['rm'], run: (f) => fs.rmSync(file(f)) },
  {
    name: 'fs/promises rm',
    operations: ['rm'],
    run: (f) => fs.promises.rm(file(f), { recursive: true }),
  },
  { name: 'rmdirSync', operations: ['rmdir'], run: (f) => fs.rmdirSync(file(f, 'sub')) },
  { name: 'unlinkSync', operations: ['unlink'], run: (f) => fs.unlinkSync(file(f)) },
  { name: 'fs/promises unlink', operations: ['unlink'], run: (f) => fs.promises.unlink(file(f)) },
  { name: 'truncateSync', operations: ['truncate'], run: (f) => fs.truncateSync(file(f), 1) },
  {
    name: 'fs/promises truncate',
    operations: ['truncate'],
    run: (f) => fs.promises.truncate(file(f), 1),
  },
  {
    name: 'utimesSync',
    operations: ['utimes'],
    run: (f) => fs.utimesSync(file(f), new Date(), new Date(0)),
  },
  {
    name: 'fs/promises utimes',
    operations: ['utimes'],
    run: (f) => fs.promises.utimes(file(f), new Date(), new Date(0)),
  },
  {
    name: 'lutimesSync',
    operations: ['lutimes'],
    run: (f) => fs.lutimesSync(file(f), new Date(), new Date(0)),
  },
  {
    name: 'futimesSync on a descriptor opened for reading',
    operations: ['futimes'],
    run: async (f) => {
      const fd = fs.openSync(file(f), 'r');
      try {
        await attempt(() => fs.futimesSync(fd, new Date(), new Date(0)));
      } finally {
        fs.closeSync(fd);
      }
    },
  },
  {
    name: 'futimes with a callback on a descriptor opened for reading',
    operations: ['futimes'],
    run: (f) =>
      cb((done) =>
        fs.open(file(f), 'r', (e, fd) =>
          e ? done(e) : fs.futimes(fd, new Date(), new Date(0), () => fs.close(fd, done)),
        ),
      )(),
  },
  {
    name: 'a file handle opened for reading changing the times',
    operations: ['utimes'],
    run: async (f) => {
      const handle = await fs.promises.open(file(f), 'r');
      try {
        await attempt(() => handle.utimes(new Date(), new Date(0)));
      } finally {
        await handle.close();
      }
    },
  },
  {
    name: 'fchownSync on a descriptor opened for reading',
    operations: ['fchown'],
    run: (f) => {
      const { uid, gid } = fs.statSync(file(f));
      const fd = fs.openSync(file(f), 'r');
      try {
        fs.fchownSync(fd, uid, gid);
      } finally {
        fs.closeSync(fd);
      }
    },
  },
  {
    name: 'fchown with a callback on a descriptor opened for reading',
    operations: ['fchown'],
    run: (f) => {
      const { uid, gid } = fs.statSync(file(f));
      return cb((done) =>
        fs.open(file(f), 'r', (e, fd) =>
          e ? done(e) : fs.fchown(fd, uid, gid, () => fs.close(fd, done)),
        ),
      )();
    },
  },
  {
    name: 'ftruncate with a callback on a descriptor opened for reading',
    operations: ['ftruncate'],
    run: (f) =>
      cb((done) =>
        fs.open(file(f), 'r', (e, fd) =>
          e ? done(e) : fs.ftruncate(fd, 1, () => fs.close(fd, done)),
        ),
      )(),
  },
  {
    name: 'fchmodSync on a descriptor opened for reading',
    operations: ['fchmod'],
    run: (f) => {
      const fd = fs.openSync(file(f), 'r');
      try {
        fs.fchmodSync(fd, 0o644);
      } finally {
        fs.closeSync(fd);
      }
    },
  },
  {
    name: 'ftruncateSync on a descriptor opened for reading',
    operations: ['ftruncate'],
    run: (f) => {
      const fd = fs.openSync(file(f), 'r');
      try {
        return attempt(() => fs.ftruncateSync(fd, 1));
      } finally {
        fs.closeSync(fd);
      }
    },
  },
  {
    name: 'copyFileSync onto a file',
    operations: ['copyFile'],
    run: (f) => fs.copyFileSync(file(f, 'other.txt'), file(f)),
  },
  {
    name: 'fs/promises copyFile',
    operations: ['copyFile'],
    run: (f) => fs.promises.copyFile(file(f, 'other.txt'), file(f)),
  },
  {
    name: 'cpSync onto a file',
    operations: ['cp'],
    run: (f) => fs.cpSync(file(f, 'other.txt'), file(f)),
  },
  {
    name: 'fs/promises cp',
    operations: ['cp'],
    run: (f) => fs.promises.cp(file(f, 'other.txt'), file(f)),
  },
  {
    name: 'symlinkSync',
    operations: ['symlink'],
    run: (f) => attempt(() => fs.symlinkSync(file(f), file(f, 'link'))),
  },
  {
    name: 'linkSync (both names)',
    operations: ['link', 'link'],
    run: (f) => attempt(() => fs.linkSync(file(f), file(f, 'link'))),
  },
  { name: 'chmodSync', operations: ['chmod'], run: (f) => fs.chmodSync(file(f), 0o644) },
  {
    name: 'fs/promises chmod',
    operations: ['chmod'],
    run: (f) => fs.promises.chmod(file(f), 0o644),
  },
  {
    name: 'chownSync',
    operations: ['chown'],
    run: (f) => {
      const { uid, gid } = fs.statSync(file(f));
      fs.chownSync(file(f), uid, gid);
    },
  },
  {
    name: 'a write stream',
    operations: ['createWriteStream'],
    run: (f) =>
      new Promise<void>((resolve, reject) => {
        const stream = fs.createWriteStream(file(f, 'streamed.txt'));
        stream.on('error', reject);
        stream.end('x', resolve);
      }),
  },
];

describe('the write trap', () => {
  let root: string;
  let folder: string;
  // Every trap a test starts, stopped after it even when the test fails before its own stop().
  const started: WriteTrap[] = [];

  function startTrap(roots: readonly string[]): WriteTrap {
    const trap = trapWrites(roots);
    started.push(trap);
    return trap;
  }

  beforeEach(async () => {
    root = await makeTempRoot();
    folder = path.join(root, 'trapped');
    fs.mkdirSync(path.join(folder, 'sub'), { recursive: true });
    fs.writeFileSync(file(folder), 'content');
    fs.writeFileSync(file(folder, 'other.txt'), 'content');
  });

  afterEach(async () => {
    for (const trap of started.splice(0)) trap.stop();
    await removeTempRoot(root);
  });

  it.each(WRITES)('records $name', async ({ operations, run }) => {
    const trap = startTrap([folder]);
    try {
      await run(folder);
    } finally {
      trap.stop();
    }
    // Node's own functions call each other (a truncate opens the file), so more may follow.
    expect(trap.writes.map((write) => write.operation).slice(0, operations.length)).toEqual(
      operations,
    );
    expect(trap.writes.every((write) => path.resolve(write.target).startsWith(root))).toBe(true);
  });

  it('records writes made through names imported before the trap started', async () => {
    const trap = startTrap([folder]);
    importedWriteFileSync(file(folder), 'x');
    await importedWriteFile(file(folder), 'x');
    trap.stop();
    expect(trap.writes.map((write) => write.operation)).toEqual(['writeFile', 'writeFile']);
  });

  it('does not record reads', async () => {
    const trap = startTrap([folder]);
    fs.readFileSync(file(folder));
    await fs.promises.readFile(file(folder));
    fs.readdirSync(folder);
    await fs.promises.readdir(folder, { recursive: true });
    fs.statSync(file(folder));
    fs.closeSync(fs.openSync(file(folder), 'r'));
    fs.closeSync(fs.openSync(file(folder), fs.constants.O_RDONLY));
    await (await fs.promises.open(file(folder), 'r')).close();
    await fs.promises.access(file(folder));
    fs.copyFileSync(file(folder), path.join(root, 'copy.txt'));
    await new Promise<void>((resolve) =>
      fs.createReadStream(file(folder)).resume().on('close', resolve),
    );
    trap.stop();
    expect(trap.writes).toEqual([]);
  });

  it('does not record writes outside the folders, a sibling with the same prefix included', async () => {
    const sibling = `${folder}-sibling`;
    fs.mkdirSync(sibling);
    const trap = startTrap([folder]);
    fs.writeFileSync(path.join(root, 'outside.txt'), 'x');
    fs.writeFileSync(file(sibling), 'x');
    await fs.promises.rm(file(sibling));
    fs.copyFileSync(file(folder), path.join(root, 'copy.txt'));
    trap.stop();
    expect(trap.writes).toEqual([]);
  });

  it('records a write that reaches the folder through .. and one into a folder below it', () => {
    const trap = startTrap([folder]);
    fs.writeFileSync(path.join(folder, 'sub', '..', '..', 'trapped', 'x.txt'), 'x');
    fs.writeFileSync(path.join(folder, 'sub', 'deep.txt'), 'x');
    trap.stop();
    expect(trap.writes).toHaveLength(2);
  });

  it('does not record a path that leaves the folder through ..', () => {
    const trap = startTrap([folder]);
    fs.writeFileSync(path.join(folder, '..', 'left.txt'), 'x');
    trap.stop();
    expect(trap.writes).toEqual([]);
  });

  it('records a write through a symbolic link to the folder when the folder is given by its target', async () => {
    const link = path.join(root, 'linked');
    try {
      fs.symlinkSync(folder, link, 'junction');
    } catch {
      return;
    }
    const trap = startTrap([link]);
    fs.writeFileSync(file(folder), 'x');
    trap.stop();
    expect(trap.writes).toHaveLength(1);
  });

  it('does not take a descriptor number reused outside the folders for the closed file', async () => {
    const outside = path.join(root, 'outside.txt');
    fs.writeFileSync(outside, 'content');
    const trap = startTrap([folder]);
    const closed = fs.openSync(file(folder), 'r');
    fs.closeSync(closed);
    const handle = await fs.promises.open(file(folder), 'r');
    const closedHandle = handle.fd;
    await handle.close();
    // The lowest free numbers are handed out first, so the closed ones come back.
    const reused = Array.from({ length: 4 }, () => fs.openSync(outside, 'r'));
    try {
      expect(reused).toEqual(expect.arrayContaining([closed, closedHandle]));
      for (const descriptor of reused) {
        await attempt(() => fs.futimesSync(descriptor, new Date(), new Date(0)));
      }
    } finally {
      for (const descriptor of reused) fs.closeSync(descriptor);
    }
    expect(trap.writes).toEqual([]);
  });

  it('leaves the file handle methods alone when an open finishes after the trap stopped', async () => {
    const before = await fs.promises.open(file(folder), 'r');
    const prototype = Object.getPrototypeOf(before);
    await before.close();
    const names = ['utimes', 'chmod', 'chown', 'truncate'];
    const originals = names.map((name) => prototype[name]);
    const trap = startTrap([folder]);
    const pending = fs.promises.open(file(folder), 'r');
    trap.stop();
    await (await pending).close();
    expect(names.map((name) => prototype[name])).toEqual(originals);
    const later = startTrap([folder]);
    await (await fs.promises.open(file(folder), 'r')).close();
    later.stop();
    expect(names.map((name) => prototype[name])).toEqual(originals);
  });

  it('records for each trap its own folders', () => {
    const first = startTrap([folder]);
    const second = startTrap([path.join(folder, 'sub')]);
    fs.writeFileSync(file(folder), 'x');
    fs.writeFileSync(path.join(folder, 'sub', 'y.txt'), 'x');
    first.stop();
    fs.writeFileSync(path.join(folder, 'sub', 'z.txt'), 'x');
    second.stop();
    expect(first.writes).toHaveLength(2);
    expect(second.writes).toHaveLength(2);
  });

  it('puts the original functions back when the last trap stops', async () => {
    const originals = {
      writeFileSync: fs.writeFileSync,
      open: fs.open,
      createWriteStream: fs.createWriteStream,
      promisesWriteFile: fs.promises.writeFile,
      promisesOpen: fs.promises.open,
      importedWriteFileSync,
      importedWriteFile,
      importedOpen,
    };
    // The methods of file handles are changed only while a trap is on, too; a handle opened
    // before the trap keeps its own `close`.
    const before = await fs.promises.open(file(folder), 'r');
    const handlePrototype = Object.getPrototypeOf(before);
    const originalUtimes = handlePrototype.utimes;
    const originalClose = before.close;
    const first = startTrap([folder]);
    const second = startTrap([folder]);
    expect(fs.writeFileSync).not.toBe(originals.writeFileSync);
    await (await fs.promises.open(file(folder), 'r')).close();
    expect(handlePrototype.utimes).not.toBe(originalUtimes);
    first.stop();
    expect(fs.writeFileSync).not.toBe(originals.writeFileSync);
    second.stop();
    expect(fs.writeFileSync).toBe(originals.writeFileSync);
    expect(fs.open).toBe(originals.open);
    expect(fs.createWriteStream).toBe(originals.createWriteStream);
    expect(fs.promises.writeFile).toBe(originals.promisesWriteFile);
    expect(fs.promises.open).toBe(originals.promisesOpen);
    expect(importedWriteFileSync).toBe(originals.writeFileSync);
    expect(importedWriteFile).toBe(originals.promisesWriteFile);
    expect(importedOpen).toBe(originals.promisesOpen);
    expect(handlePrototype.utimes).toBe(originalUtimes);
    expect(before.close).toBe(originalClose);
    await before.close();
    fs.writeFileSync(file(folder), 'after');
    expect(second.writes).toEqual([]);
  });
});

describe('the paths the trap compares', () => {
  it.each([
    ['/mnt/c/Data/Game/osu!', 'C:\\data\\game\\OSU!'],
    ['/mnt/d/Games/osu/', 'd:/games/osu'],
    ['/mnt/c/a/b/../c', 'C:\\a\\c'],
    ['C:\\a\\b', '\\\\?\\C:\\a\\b'],
  ])('%s and %s are the same place', (wsl, windows) => {
    expect(comparablePath(wsl)).toBe(comparablePath(windows));
  });

  it.for<[string, string]>([
    ['/mnt/c/a', '/mnt/d/a'],
    ['/mnt/c/a', 'C:\\ab'],
    ['/srv/data/Osu', '/srv/data/osu'],
  ])('%s and %s are different places', ([first, second], context) => {
    // The last pair differs in case on Linux's own file systems only.
    if (process.platform === 'win32' && first.startsWith('/srv')) {
      context.skip('names that differ only in case are one place on Windows');
    }
    expect(comparablePath(first)).not.toBe(comparablePath(second));
  });
});
