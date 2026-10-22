import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  caseInsensitiveAt,
  defaultCaseInsensitive,
  foldersOverlap,
} from '../src/installs/folder-overlap.ts';
import {
  SUPPORTED_REALM_FILE_FORMAT,
  parseRealmHeader,
  snapshotLazerRealm,
} from '../src/installs/lazer/snapshot.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

/** A file that starts with a Realm header (the rest is filler; nothing here opens it). */
function realmBytes(options: { format?: number; topRef?: number; size?: number } = {}): Buffer {
  const bytes = Buffer.alloc(options.size ?? 4096, 7);
  bytes.writeBigUInt64LE(BigInt(options.topRef ?? 1000), 0);
  bytes.writeBigUInt64LE(0n, 8);
  bytes.write('T-DB', 16, 'latin1');
  bytes[20] = options.format ?? SUPPORTED_REALM_FILE_FORMAT;
  bytes[21] = options.format ?? SUPPORTED_REALM_FILE_FORMAT;
  bytes[22] = 0;
  bytes[23] = 0;
  return bytes;
}

let root: string;
let lazerDir: string;
let cacheDir: string;

beforeEach(async () => {
  root = await makeTempRoot();
  lazerDir = path.join(root, 'lazer');
  cacheDir = path.join(root, 'cache', 'lazer');
  await mkdir(lazerDir);
});

afterEach(async () => {
  await removeTempRoot(root);
});

/** Every file of lazer's folder with its size, time and content hash. */
async function fingerprint(): Promise<string[]> {
  const entries = await readdir(lazerDir);
  return Promise.all(
    entries.sort().map(async (name) => {
      const file = path.join(lazerDir, name);
      const info = await stat(file);
      const hash = createHash('sha256')
        .update(await readFile(file))
        .digest('hex');
      return `${name} ${info.size} ${info.mtimeMs} ${hash}`;
    }),
  );
}

describe('parseRealmHeader', () => {
  it('reads the file format of the current top ref', () => {
    const bytes = realmBytes({ format: 24 });
    bytes[21] = 22;
    expect(parseRealmHeader(bytes)).toEqual({ topRefs: [1000n, 0n], fileFormat: 24, flags: 0 });
    bytes[23] = 1;
    expect(parseRealmHeader(bytes)?.fileFormat).toBe(22);
  });

  it('refuses what is not a Realm header', () => {
    expect(parseRealmHeader(Buffer.alloc(24))).toBeNull();
    expect(parseRealmHeader(realmBytes().subarray(0, 23))).toBeNull();
  });
});

describe('foldersOverlap', () => {
  const posix = path.posix;
  const win32 = path.win32;

  it('treats a child whose name starts with ".." as inside, and a sibling as outside', () => {
    expect(foldersOverlap('/x/osu', '/x/osu/..cache', false, posix)).toBe(true);
    expect(foldersOverlap('/x/osu', '/x/osu/a/../..b', false, posix)).toBe(true);
    expect(foldersOverlap('/x/osu', '/x/cache', false, posix)).toBe(false);
    expect(foldersOverlap('/x/osu', '/x/osu-cache', false, posix)).toBe(false);
    expect(foldersOverlap('/x/osu/cache', '/x/osu', false, posix)).toBe(true);
    expect(foldersOverlap('/x/osu', '/x/osu', false, posix)).toBe(true);
  });

  it('compares without case only where the file system ignores it', () => {
    expect(foldersOverlap('/x/osu', '/x/OSU/cache', false, posix)).toBe(false);
    expect(foldersOverlap('/x/osu', '/x/OSU/cache', true, posix)).toBe(true);
    expect(foldersOverlap('C:\\Users\\Me\\osu', 'c:\\users\\me\\OSU\\cache', true, win32)).toBe(
      true,
    );
  });

  it('keeps folders on different drives apart', () => {
    expect(foldersOverlap('C:\\osu', 'D:\\osu\\cache', true, win32)).toBe(false);
    expect(foldersOverlap('C:\\osu', 'C:\\osu\\..cache', true, win32)).toBe(true);
  });
});

/** Whether `root` is on a Linux file system that tells case apart (not drvfs under /mnt). */
const caseSensitiveTemp = () => process.platform === 'linux' && !root.startsWith('/mnt/');

/** A scratch folder under Windows' temp folder, from WSL (drvfs ignores case), or null. */
function windowsScratchParent(): string | null {
  if (process.platform !== 'linux' || !existsSync('/mnt/c')) return null;
  const temp = spawnSync('cmd.exe', ['/d', '/c', 'echo %TEMP%'], {
    cwd: '/mnt/c',
    encoding: 'utf8',
  });
  if (temp.status !== 0) return null;
  // C:\Users\me\AppData\Local\Temp → /mnt/c/Users/me/AppData/Local/Temp
  const match = /^([A-Za-z]):\\(.*)$/.exec(temp.stdout.trim());
  const folder = match ? `/mnt/${match[1]!.toLowerCase()}/${match[2]!.replaceAll('\\', '/')}` : '';
  return folder && existsSync(folder) ? folder : null;
}

describe('the case of folder names', () => {
  it('tells case apart where the file system does', async (context) => {
    if (!caseSensitiveTemp()) {
      context.skip('needs a case-sensitive temporary folder (Linux, outside /mnt)');
    }
    // lazer in <root>/osu, the cache in <root>/OSU/cache: different folders on ext4.
    const osu = path.join(root, 'osu');
    await mkdir(osu);
    await writeFile(path.join(osu, 'client.realm'), realmBytes());
    const snapshot = await snapshotLazerRealm({
      lazerDir: osu,
      cacheDir: path.join(root, 'OSU', 'cache'),
    });
    expect(snapshot.status).toBe('ok');
  });

  it("assumes the platform's usual case rule for a folder that does not exist", async () => {
    // Where Windows drives are mounted in WSL: case is ignored there by default.
    const missing = '/mnt/c/ord-missing-folder-for-a-test/Songs';
    expect(await caseInsensitiveAt(missing)).toBe(true);
    expect(await caseInsensitiveAt(path.join(root, 'missing', 'Songs'))).toBe(
      defaultCaseInsensitive(process.platform, path.join(root, 'missing', 'Songs')),
    );
  });

  it('says case matters for an existing folder whose flipped name is not there', async (context) => {
    if (!caseSensitiveTemp()) {
      context.skip('needs a case-sensitive temporary folder (Linux, outside /mnt)');
    }
    const songs = path.join(root, 'Songs');
    await mkdir(songs);
    expect(await caseInsensitiveAt(songs)).toBe(false);
  });

  it('ignores case on a Windows drive in WSL', async (context) => {
    const parent = windowsScratchParent();
    if (parent === null) context.skip('needs WSL with the Windows drive at /mnt/c');
    const scratch = await mkdtemp(path.join(parent!, 'ord-case-test-'));
    try {
      const osu = path.join(scratch, 'osu');
      await mkdir(osu);
      await writeFile(path.join(osu, 'client.realm'), realmBytes());
      await expect(
        snapshotLazerRealm({ lazerDir: osu, cacheDir: path.join(scratch, 'OSU', 'cache') }),
      ).rejects.toThrow('must not overlap');
      expect(await readdir(osu)).toEqual(['client.realm']);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });
});

describe('defaultCaseInsensitive', () => {
  it('holds on Windows, macOS and Windows drives in WSL', () => {
    expect(defaultCaseInsensitive('win32', 'C:\\osu')).toBe(true);
    expect(defaultCaseInsensitive('darwin', '/Users/me/osu')).toBe(true);
    expect(defaultCaseInsensitive('linux', '/mnt/c/Users/me/osu')).toBe(true);
    expect(defaultCaseInsensitive('linux', '/mnt/d')).toBe(true);
    expect(defaultCaseInsensitive('linux', '/home/me/osu')).toBe(false);
    expect(defaultCaseInsensitive('linux', '/mnt/data/osu')).toBe(false);
  });
});

describe('snapshotLazerRealm', () => {
  it("copies client.realm into the cache and leaves lazer's folder as it was", async () => {
    const content = realmBytes({ size: 300_000 });
    await writeFile(path.join(lazerDir, 'client.realm'), content);
    await writeFile(path.join(lazerDir, 'client.realm.lock'), 'lock');
    const before = await fingerprint();

    const snapshot = await snapshotLazerRealm({ lazerDir, cacheDir });

    if (snapshot.status !== 'ok') throw new Error(`snapshot failed: ${snapshot.status}`);
    expect(snapshot.fileFormat).toBe(SUPPORTED_REALM_FILE_FORMAT);
    expect(path.dirname(snapshot.path)).toBe(cacheDir);
    expect(path.basename(snapshot.path)).toMatch(/^snapshot-[0-9a-f]{12}\.realm$/);
    expect(await readFile(snapshot.path)).toEqual(content);
    expect(await readdir(cacheDir)).toEqual([path.basename(snapshot.path)]);
    expect(await fingerprint()).toEqual(before);
  });

  it('reports a missing database', async () => {
    expect(await snapshotLazerRealm({ lazerDir, cacheDir })).toEqual({ status: 'notFound' });
    expect(await snapshotLazerRealm({ lazerDir: path.join(root, 'nowhere'), cacheDir })).toEqual({
      status: 'notFound',
    });
  });

  it('reports a file that is not a Realm database without copying it', async () => {
    await writeFile(
      path.join(lazerDir, 'client.realm'),
      'not a database, but long enough for a header',
    );
    expect(await snapshotLazerRealm({ lazerDir, cacheDir })).toEqual({ status: 'notRealm' });
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('reports a newer file format without copying it', async () => {
    await writeFile(
      path.join(lazerDir, 'client.realm'),
      realmBytes({ format: SUPPORTED_REALM_FILE_FORMAT + 1 }),
    );
    expect(await snapshotLazerRealm({ lazerDir, cacheDir })).toEqual({
      status: 'formatNewer',
      fileFormat: SUPPORTED_REALM_FILE_FORMAT + 1,
    });
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('copies an older file format (the helper upgrades the copy)', async () => {
    await writeFile(path.join(lazerDir, 'client.realm'), realmBytes({ format: 23 }));
    expect(await snapshotLazerRealm({ lazerDir, cacheDir })).toMatchObject({
      status: 'ok',
      fileFormat: 23,
    });
  });

  it('copies again when lazer committed a write during the copy', async () => {
    const source = path.join(lazerDir, 'client.realm');
    await writeFile(source, realmBytes({ topRef: 1000 }));
    let copies = 0;
    const snapshot = await snapshotLazerRealm({
      lazerDir,
      cacheDir,
      retryDelayMs: 1,
      copy: async (from, to) => {
        copies++;
        await copyFile(from, to);
        // A commit switches the top ref; the first copy may be inconsistent.
        if (copies === 1) await writeFile(source, realmBytes({ topRef: 2000 }));
      },
    });
    expect(copies).toBe(2);
    expect(snapshot.status).toBe('ok');
    if (snapshot.status !== 'ok') throw new Error('no copy');
    const copied = await readFile(snapshot.path);
    expect(parseRealmHeader(copied)?.topRefs[0]).toBe(2000n);
  });

  it('notices a size change even when the header is the same', async () => {
    const source = path.join(lazerDir, 'client.realm');
    await writeFile(source, realmBytes({ size: 4096 }));
    let copies = 0;
    await snapshotLazerRealm({
      lazerDir,
      cacheDir,
      retryDelayMs: 1,
      copy: async (from, to) => {
        copies++;
        await copyFile(from, to);
        if (copies === 1) await writeFile(source, realmBytes({ size: 8192 }));
      },
    });
    expect(copies).toBe(2);
  });

  it('copies again when the copy differs although the source did not change', async () => {
    await writeFile(path.join(lazerDir, 'client.realm'), realmBytes());
    let copies = 0;
    const snapshot = await snapshotLazerRealm({
      lazerDir,
      cacheDir,
      retryDelayMs: 1,
      copy: async (from, to) => {
        copies++;
        await copyFile(from, to);
        // A copy that came out wrong (a short read, say): its header differs.
        if (copies === 1) await writeFile(to, realmBytes({ topRef: 4242 }));
      },
    });
    expect(copies).toBe(2);
    if (snapshot.status !== 'ok') throw new Error('no copy');
    expect(parseRealmHeader(await readFile(snapshot.path))?.topRefs[0]).toBe(1000n);
  });

  it('reports a file shorter than a header (being created) as busy', async () => {
    await writeFile(path.join(lazerDir, 'client.realm'), '');
    expect(await snapshotLazerRealm({ lazerDir, cacheDir, retryDelayMs: 1 })).toEqual({
      status: 'busy',
    });
  });

  it('removes copies an earlier read left behind', async () => {
    await writeFile(path.join(lazerDir, 'client.realm'), realmBytes());
    await mkdir(cacheDir, { recursive: true });
    await writeFile(path.join(cacheDir, 'snapshot-0123456789ab.realm'), 'stale');
    await writeFile(path.join(cacheDir, 'snapshot-0123456789ab.realm.lock'), 'stale');
    await writeFile(path.join(cacheDir, 'lazer-index.ndjson'), 'kept');
    const snapshot = await snapshotLazerRealm({ lazerDir, cacheDir });
    if (snapshot.status !== 'ok') throw new Error('no copy');
    expect((await readdir(cacheDir)).sort()).toEqual(
      ['lazer-index.ndjson', path.basename(snapshot.path)].sort(),
    );
  });

  describe('refuses folders that overlap', () => {
    beforeEach(async () => {
      await writeFile(path.join(lazerDir, 'client.realm'), realmBytes());
    });

    it('when they are the same folder', async () => {
      await expect(snapshotLazerRealm({ lazerDir, cacheDir: lazerDir })).rejects.toThrow(
        'must not overlap',
      );
    });

    it('when the cache would be inside the lazer folder, without creating it', async () => {
      const inside = path.join(lazerDir, 'cache', 'lazer');
      await expect(snapshotLazerRealm({ lazerDir, cacheDir: inside })).rejects.toThrow(
        'must not overlap',
      );
      expect(await readdir(lazerDir)).toEqual(['client.realm']);
    });

    it('when the cache is a child folder whose name starts with two dots', async () => {
      const dotted = path.join(lazerDir, '..cache');
      await expect(snapshotLazerRealm({ lazerDir, cacheDir: dotted })).rejects.toThrow(
        'must not overlap',
      );
      expect(await readdir(lazerDir)).toEqual(['client.realm']);
    });

    it('when the lazer folder is inside the cache', async () => {
      await expect(snapshotLazerRealm({ lazerDir, cacheDir: root })).rejects.toThrow(
        'must not overlap',
      );
    });

    it('when a link leads from one into the other', async () => {
      const link = path.join(root, 'lazer-link');
      try {
        await symlink(lazerDir, link, 'junction');
      } catch {
        return; // links need extra rights on some Windows setups
      }
      await expect(
        snapshotLazerRealm({ lazerDir: link, cacheDir: path.join(lazerDir, 'cache') }),
      ).rejects.toThrow('must not overlap');
      await expect(
        snapshotLazerRealm({ lazerDir, cacheDir: path.join(link, 'cache') }),
      ).rejects.toThrow('must not overlap');
      expect(await readdir(lazerDir)).toEqual(['client.realm']);
    });
  });

  it('gives up as busy when the file keeps changing', async () => {
    const source = path.join(lazerDir, 'client.realm');
    await writeFile(source, realmBytes());
    let topRef = 1000;
    let copies = 0;
    const snapshot = await snapshotLazerRealm({
      lazerDir,
      cacheDir,
      retryDelayMs: 1,
      copy: async (from, to) => {
        copies++;
        await copyFile(from, to);
        topRef += 8;
        await writeFile(source, realmBytes({ topRef }));
      },
    });
    expect(snapshot).toEqual({ status: 'busy' });
    expect(copies).toBe(3);
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('retries a copy the system refuses for the moment', async () => {
    await writeFile(path.join(lazerDir, 'client.realm'), realmBytes());
    let copies = 0;
    const snapshot = await snapshotLazerRealm({
      lazerDir,
      cacheDir,
      retryDelayMs: 1,
      copy: async (from, to) => {
        copies++;
        if (copies === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        await copyFile(from, to);
      },
    });
    expect(snapshot.status).toBe('ok');
    expect(copies).toBe(2);
  });

  describe.each([
    { code: 'EPERM', platform: 'win32', lock: true },
    { code: 'EACCES', platform: 'win32', lock: true },
    { code: 'EPERM', platform: 'linux', lock: false },
    { code: 'EACCES', platform: 'darwin', lock: false },
  ] as const)('a copy refused with $code on $platform', ({ code, platform, lock }) => {
    const realPlatform = process.platform;
    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: platform, configurable: true });
    });
    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
    });

    it(lock ? 'is a lock: retried, then busy' : 'is a real error: thrown at once', async () => {
      await writeFile(path.join(lazerDir, 'client.realm'), realmBytes());
      let copies = 0;
      const snapshot = snapshotLazerRealm({
        lazerDir,
        cacheDir,
        retryDelayMs: 1,
        copy: async () => {
          copies++;
          throw Object.assign(new Error('refused'), { code });
        },
      });
      if (lock) {
        expect(await snapshot).toEqual({ status: 'busy' });
        expect(copies).toBe(3);
      } else {
        await expect(snapshot).rejects.toThrow('refused');
        expect(copies).toBe(1);
      }
      expect(await readdir(cacheDir)).toEqual([]);
    });
  });

  it('stops when cancelled', async () => {
    await writeFile(path.join(lazerDir, 'client.realm'), realmBytes());
    const controller = new AbortController();
    controller.abort();
    await expect(
      snapshotLazerRealm({ lazerDir, cacheDir, signal: controller.signal }),
    ).rejects.toThrow();
    expect(await readdir(cacheDir)).toEqual([]);
  });
});
