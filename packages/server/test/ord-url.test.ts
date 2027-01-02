import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ordUrl } from '@ord/core';
import { DirectoryListings, resolveOrdUrl } from '../src/index.ts';
import type { OrdRoots } from '../src/index.ts';
import type { OrdResolution } from '../src/file-resolution.ts';
import type { LocalFileResolver } from '../src/ord-url.ts';

let base: string;
let roots: OrdRoots;
/** Whether this machine allows creating file symbolic links (Windows needs a privilege). */
let canSymlinkFiles = true;

async function tryLink(
  target: string,
  link: string,
  type: 'file' | 'junction' | 'dir',
): Promise<boolean> {
  try {
    await symlink(target, link, type);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return false;
    throw error;
  }
}

beforeAll(async () => {
  base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ord-url-test-')));
  const library = path.join(base, 'library');
  const set = path.join(library, 'songs', '123 Artist - Title');
  await mkdir(path.join(set, 'SB', 'Sub'), { recursive: true });
  await writeFile(path.join(set, 'Audio.MP3'), 'audio');
  await writeFile(path.join(set, 'SB', 'Sub', 'Star.PNG'), 'star');
  await writeFile(path.join(set, 'name with spaces & #hash%.png'), 'odd');
  await writeFile(path.join(set, '日本語.png'), 'unicode');
  await mkdir(path.join(library, 'skins', 'MySkin'), { recursive: true });
  await writeFile(path.join(library, 'skins', 'MySkin', 'skin.ini'), '[General]');
  await writeFile(path.join(library, 'secret-in-library.txt'), 'library root file');

  const builtin = path.join(base, 'builtin');
  await mkdir(path.join(builtin, 'clean'), { recursive: true });
  await writeFile(path.join(builtin, 'clean', 'hitcircle.png'), 'circle');
  await mkdir(path.join(base, 'styles', 'made.up', 'images'), { recursive: true });
  await writeFile(path.join(base, 'styles', 'made.up', 'images', 'face.png'), 'face');
  await writeFile(path.join(base, 'styles', 'made.up', 'style.json'), '{}');

  const app = path.join(base, 'app');
  await mkdir(path.join(app, 'assets'), { recursive: true });
  await writeFile(path.join(app, 'index.html'), '<!doctype html>');
  await writeFile(path.join(app, 'assets', 'main.js'), '');

  await writeFile(path.join(base, 'outside.txt'), 'secret');
  await mkdir(path.join(base, 'outside-dir'), { recursive: true });
  await writeFile(path.join(base, 'outside-dir', 'file.txt'), 'secret');

  // Links that escape the library and one that stays inside.
  canSymlinkFiles = await tryLink(
    path.join(base, 'outside.txt'),
    path.join(set, 'escape.txt'),
    'file',
  );
  if (canSymlinkFiles) {
    await symlink(path.join(set, 'Audio.MP3'), path.join(set, 'inner-link.mp3'), 'file');
  }
  // Junctions need no privilege on Windows; elsewhere the type is ignored.
  await symlink(
    path.join(base, 'outside-dir'),
    path.join(library, 'songs', 'escape-set'),
    'junction',
  );

  roots = {
    songs: path.join(library, 'songs'),
    skins: path.join(library, 'skins'),
    replays: path.join(library, 'replays'),
    assets: path.join(library, 'assets'),
    pictures: path.join(library, 'pictures'),
    builtinSkins: builtin,
    builtinStyles: path.join(base, 'styles'),
    app,
    local: null,
  };
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

function expectFile(result: OrdResolution, ...relative: string[]): void {
  expect(result).toEqual({ ok: true, filePath: expect.any(String) });
  if (!result.ok) return;
  expect(path.relative(base, result.filePath).split(path.sep)).toEqual(relative);
}

function expectStatus(result: OrdResolution, status: 400 | 403 | 404): void {
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.status).toBe(status);
    expect(result.reason).not.toContain(base);
  }
}

function expectRejected(result: OrdResolution): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect([400, 403, 404]).toContain(result.status);
}

describe('resolveOrdUrl: valid URLs', () => {
  it('serves a beatmap set file by its exact name', async () => {
    expectFile(
      await resolveOrdUrl('ord://imported/songs/123%20Artist%20-%20Title/Audio.MP3', roots),
      'library',
      'songs',
      '123 Artist - Title',
      'Audio.MP3',
    );
  });

  it('looks names up case-insensitively, at every level', async () => {
    expectFile(
      await resolveOrdUrl('ord://imported/songs/123%20artist%20-%20TITLE/sb/SUB/star.png', roots),
      'library',
      'songs',
      '123 Artist - Title',
      'SB',
      'Sub',
      'Star.PNG',
    );
  });

  it('decodes percent-encoded special characters and Unicode', async () => {
    expectFile(
      await resolveOrdUrl(
        `ord://imported/songs/123%20Artist%20-%20Title/${encodeURIComponent('name with spaces & #hash%.png')}`,
        roots,
      ),
      'library',
      'songs',
      '123 Artist - Title',
      'name with spaces & #hash%.png',
    );
    expectFile(
      await resolveOrdUrl(
        `ord://imported/songs/123%20Artist%20-%20Title/${encodeURIComponent('日本語.png')}`,
        roots,
      ),
      'library',
      'songs',
      '123 Artist - Title',
      '日本語.png',
    );
  });

  it('serves skins, built-in skins, pictures of built-in styles and app files', async () => {
    expectFile(
      await resolveOrdUrl('ord://imported/skins/myskin/SKIN.INI', roots),
      'library',
      'skins',
      'MySkin',
      'skin.ini',
    );
    expectFile(
      await resolveOrdUrl('ord://builtin/skins/clean/hitcircle.png', roots),
      'builtin',
      'clean',
      'hitcircle.png',
    );
    expectFile(
      await resolveOrdUrl('ord://builtin/styles/made.up/images/face.png', roots),
      'styles',
      'made.up',
      'images',
      'face.png',
    );
    expectFile(await resolveOrdUrl('ord://app/assets/main.js', roots), 'app', 'assets', 'main.js');
    expectFile(await resolveOrdUrl('ord://app/', roots), 'app', 'index.html');
    expectFile(await resolveOrdUrl('ord://app', roots), 'app', 'index.html');
  });

  it('serves no imported file while the library moves, and the others as usual', async () => {
    const moving: OrdRoots = { ...roots, importedUnavailable: () => true };
    expect(await resolveOrdUrl('ord://imported/skins/myskin/SKIN.INI', moving)).toMatchObject({
      ok: false,
      status: 404,
    });
    expect((await resolveOrdUrl('ord://builtin/skins/clean/hitcircle.png', moving)).ok).toBe(true);
    expect((await resolveOrdUrl('ord://app/', moving)).ok).toBe(true);
  });

  it('ignores the query and fragment', async () => {
    expectFile(
      await resolveOrdUrl('ord://builtin/skins/clean/hitcircle.png?v=2#x', roots),
      'builtin',
      'clean',
      'hitcircle.png',
    );
  });

  it('accepts the host in any case', async () => {
    expectFile(
      await resolveOrdUrl('ord://IMPORTED/skins/MySkin/skin.ini', roots),
      'library',
      'skins',
      'MySkin',
      'skin.ini',
    );
  });

  it('follows a symbolic link that stays inside the folder', async (context) => {
    // Creating file symbolic links on Windows needs Developer Mode or administrator rights.
    if (!canSymlinkFiles) context.skip();
    const result = await resolveOrdUrl(
      'ord://imported/songs/123%20Artist%20-%20Title/inner-link.mp3',
      roots,
    );
    expectFile(result, 'library', 'songs', '123 Artist - Title', 'Audio.MP3');
  });
});

describe('ordUrl', () => {
  it('builds URLs that resolve to the named files', async () => {
    expectFile(
      await resolveOrdUrl(ordUrl('songs', 'imported:123 Artist - Title', 'SB/Sub/Star.PNG'), roots),
      'library',
      'songs',
      '123 Artist - Title',
      'SB',
      'Sub',
      'Star.PNG',
    );
    expectFile(
      await resolveOrdUrl(
        ordUrl(
          { source: 'imported', kind: 'songs', id: '123 Artist - Title' },
          'name with spaces & #hash%.png',
        ),
        roots,
      ),
      'library',
      'songs',
      '123 Artist - Title',
      'name with spaces & #hash%.png',
    );
    expectFile(
      await resolveOrdUrl(ordUrl('skins', 'imported:MySkin', 'skin.ini'), roots),
      'library',
      'skins',
      'MySkin',
      'skin.ini',
    );
    expectFile(
      await resolveOrdUrl(ordUrl('skins', 'builtin:clean', 'hitcircle.png'), roots),
      'builtin',
      'clean',
      'hitcircle.png',
    );
  });
});

describe('resolveOrdUrl with a listing cache', () => {
  it('serves from cached listings and sees renamed files once cleared', async () => {
    const listings = new DirectoryListings();
    const dir = path.join(base, 'builtin', 'cached');
    await mkdir(dir);
    await writeFile(path.join(dir, 'Old.png'), 'x');
    const url = 'ord://builtin/skins/cached/old.png';
    expectFile(await resolveOrdUrl(url, roots, listings), 'builtin', 'cached', 'Old.png');
    await rename(path.join(dir, 'Old.png'), path.join(dir, 'tmp.png'));
    await rename(path.join(dir, 'tmp.png'), path.join(dir, 'OLD.png'));
    // The cached spelling is gone on a case-sensitive file system; elsewhere it still opens.
    const stale = await resolveOrdUrl(url, roots, listings);
    if (stale.ok) expect(path.basename(stale.filePath).toLowerCase()).toBe('old.png');
    else expect(stale.status).toBe(404);
    listings.clear();
    expectFile(await resolveOrdUrl(url, roots, listings), 'builtin', 'cached', 'OLD.png');
  });
});

describe('resolveOrdUrl: not found', () => {
  it('returns 404 for missing files, folders and unknown areas', async () => {
    for (const url of [
      'ord://imported/songs/123%20Artist%20-%20Title/missing.png',
      'ord://imported/songs/nope/Audio.MP3',
      'ord://imported/replays/x/y',
      'ord://imported/songs/123%20Artist%20-%20Title',
      'ord://imported/secret-in-library.txt',
      'ord://imported/songs',
      'ord://builtin/skins/clean',
      'ord://builtin/skins/missing/hitcircle.png',
      'ord://unknown/songs/a/b',
      // A kind the source does not have, or no item id and file.
      'ord://builtin/songs/clean/hitcircle.png',
      'ord://imported/replays/123%20Artist%20-%20Title/Audio.MP3',
      'ord://imported/skins/MySkin',
      'ord://builtin/skins',
      'ord://builtin/styles/made.up/style.json',
      'ord://builtin/styles/made.up/images',
      'ord://builtin/styles/made.up/images/none.png',
      'ord://builtin/styles/other/images/face.png',
      'ord://imported',
      // The hosts used before URLs named the item's source.
      'ord://library/songs/123%20Artist%20-%20Title/Audio.MP3',
      'ord://builtin-skin/clean/hitcircle.png',
    ]) {
      expectStatus(await resolveOrdUrl(url, roots), 404);
    }
  });

  it('answers 404 for stable and lazer when they are not served, even for names that exist elsewhere', async () => {
    for (const source of ['stable', 'lazer', 'STABLE']) {
      for (const tail of ['songs/123%20Artist%20-%20Title/Audio.MP3', 'skins/MySkin/skin.ini']) {
        expectStatus(await resolveOrdUrl(`ord://${source}/${tail}`, roots), 404);
      }
    }
  });

  it('hands stable and lazer URLs to the local resolver only after checking them', async () => {
    const calls: unknown[] = [];
    const local: LocalFileResolver = {
      resolve: async (source, kind, segments) => {
        calls.push([source, kind, segments]);
        return { ok: false, status: 404, reason: 'recorded' };
      },
    };
    const withLocal = { ...roots, local };
    await resolveOrdUrl('ord://stable/songs/1%20Set/Sub/A%20B.png', withLocal);
    await resolveOrdUrl('ord://LAZER/replays/abc.osr', withLocal);
    await resolveOrdUrl('ord://lazer/skins/id/skin.ini', withLocal);
    expect(calls).toEqual([
      ['stable', 'songs', ['1 Set', 'Sub', 'A B.png']],
      ['lazer', 'replays', ['abc.osr']],
      ['lazer', 'skins', ['id', 'skin.ini']],
    ]);
    calls.length = 0;
    for (const url of [
      'ord://stable/songs/1%20Set/..%2Fx',
      'ord://stable/songs/1%20Set/../x',
      'ord://stable/songs/1%20Set',
      'ord://stable/replays/a/b.osr',
      'ord://stable/files/a/b',
      'ord://lazer/songs/x/C%3A%5Cwindows',
      'ord://lazer/songs/x/%00',
    ]) {
      expect((await resolveOrdUrl(url, withLocal)).ok, url).toBe(false);
    }
    expect(calls).toEqual([]);
  });

  it('returns 404 for a directory', async () => {
    expectStatus(
      await resolveOrdUrl('ord://imported/songs/123%20Artist%20-%20Title/SB', roots),
      404,
    );
  });

  it('does not serve app files when the app root is not configured', async () => {
    expectStatus(await resolveOrdUrl('ord://app/index.html', { ...roots, app: null }), 404);
  });

  it('returns 404 when the area folder does not exist', async () => {
    expectStatus(
      await resolveOrdUrl('ord://builtin/skins/clean/hitcircle.png', {
        ...roots,
        builtinSkins: path.join(base, 'nope'),
      }),
      404,
    );
  });

  it('does not match Windows short (8.3) names', async () => {
    expectStatus(await resolveOrdUrl('ord://imported/songs/123ART~1/Audio.MP3', roots), 404);
  });
});

describe('resolveOrdUrl: traversal and other attacks', () => {
  const set = 'ord://imported/songs/123%20Artist%20-%20Title';

  it('rejects literal dot segments in the raw URL', async () => {
    for (const url of [
      `${set}/../../../outside.txt`,
      `${set}/./Audio.MP3`,
      'ord://imported/songs/../../outside.txt',
      'ord://builtin/skins/../../imported/skins/MySkin/skin.ini',
      'ord://app/../outside.txt',
    ]) {
      expectStatus(await resolveOrdUrl(url, roots), 403);
    }
  });

  it('rejects percent-encoded traversal', async () => {
    for (const url of [
      `${set}/%2e%2e/%2e%2e/%2e%2e/outside.txt`,
      `${set}/%2E%2E/%2E%2E/%2E%2E/outside.txt`,
      `${set}/..%2f..%2f..%2foutside.txt`,
      `${set}/..%2F..%2F..%2Foutside.txt`,
      `${set}/%2e%2e%2f%2e%2e%2f%2e%2e%2foutside.txt`,
      `${set}/..%5c..%5c..%5coutside.txt`,
      `${set}/%2e%2e%5c%2e%2e%5coutside.txt`,
      `${set}/..%2F../outside.txt`,
      'ord://imported/songs/%2e%2e/%2e%2e/outside.txt',
    ]) {
      expectRejected(await resolveOrdUrl(url, roots));
    }
  });

  it('treats double-encoded dots as a literal (missing) file name', async () => {
    expectStatus(await resolveOrdUrl(`${set}/%252e%252e/%252e%252e/outside.txt`, roots), 404);
  });

  it('rejects backslash tricks', async () => {
    for (const url of [
      `${set}\\..\\..\\..\\outside.txt`,
      `${set}/..\\..\\..\\outside.txt`,
      `${set}/SB\\Sub\\Star.PNG`,
      `${set}/%5c..%5c..%5coutside.txt`,
      'ord://imported\\songs\\x\\y',
    ]) {
      expectRejected(await resolveOrdUrl(url, roots));
    }
  });

  it('rejects absolute paths and drive letters', async () => {
    for (const url of [
      `ord://imported/songs/${encodeURIComponent(path.join(base, 'outside-dir'))}/file.txt`,
      `${set}/${encodeURIComponent(path.join(base, 'outside.txt'))}`,
      `${set}/C:/Windows/win.ini`,
      `${set}/C%3A%5CWindows%5Cwin.ini`,
      `${set}/%2Fetc%2Fpasswd`,
      'ord://imported//etc/passwd',
      `${set}//etc/passwd`,
      `${set}/Audio.MP3:stream`,
    ]) {
      expectRejected(await resolveOrdUrl(url, roots));
    }
  });

  it('rejects NUL bytes and control characters', async () => {
    for (const url of [`${set}/Audio.MP3%00.png`, `${set}/Audio%0A.MP3`, `${set}/%00`]) {
      expectStatus(await resolveOrdUrl(url, roots), 403);
    }
  });

  it('rejects names Windows would alter: trailing dots or spaces, device names, streams', async () => {
    for (const url of [
      'ord://builtin/skins/clean/hitcircle.png.',
      'ord://builtin/skins/clean/hitcircle.png%20',
      'ord://builtin/skins/clean./hitcircle.png',
      'ord://builtin/skins/clean/CON',
      'ord://builtin/skins/clean/nul.png',
      'ord://builtin/skins/clean/hitcircle.png%3A%24DATA',
      'ord://builtin/skins/clean/a%3Cb%3E.png',
    ]) {
      expectStatus(await resolveOrdUrl(url, roots), 403);
    }
  });

  it('rejects Windows dot-and-space variants of ..', async () => {
    for (const url of [
      `${set}/.../outside.txt`,
      `${set}/..%20/..%20/outside.txt`,
      `${set}/.%20./x`,
    ]) {
      expectRejected(await resolveOrdUrl(url, roots));
    }
    expectStatus(await resolveOrdUrl(`${set}/..%20/..%20/outside.txt`, roots), 403);
  });

  it('limits the number of path segments', async () => {
    // Short URLs, far below the length limit: only the segment count decides.
    const within = `ord://imported/songs/${'a/'.repeat(62)}x`;
    const beyond = `ord://imported/songs/${'a/'.repeat(63)}x`;
    expect(await resolveOrdUrl(within, roots)).toMatchObject({ ok: false, status: 404 });
    expect(await resolveOrdUrl(beyond, roots)).toEqual({
      ok: false,
      status: 400,
      reason: 'too many path segments',
    });
  });

  it('rejects malformed percent-encoding', async () => {
    expectStatus(await resolveOrdUrl(`${set}/%E0%A4%A.png`, roots), 400);
    expectStatus(await resolveOrdUrl(`${set}/%zz`, roots), 400);
  });

  it('rejects other schemes, credentials, ports and oversized URLs', async () => {
    for (const url of [
      'file:///etc/passwd',
      'http://library/songs/a/b',
      'ord:imported/songs/a/b',
      'ord://user:pass@imported/songs/123%20Artist%20-%20Title/Audio.MP3',
      'ord://imported:8080/songs/123%20Artist%20-%20Title/Audio.MP3',
      `${set}/${'a/'.repeat(5000)}x`,
      'not a url',
      '',
    ]) {
      expectStatus(await resolveOrdUrl(url, roots), 400);
    }
  });

  it('rejects a symbolic link to a file outside the library', async (context) => {
    if (!canSymlinkFiles) context.skip();
    expectStatus(await resolveOrdUrl(`${set}/escape.txt`, roots), 403);
  });

  it('rejects a linked folder that points outside the library', async () => {
    expectStatus(await resolveOrdUrl('ord://imported/songs/escape-set/file.txt', roots), 403);
    expectStatus(await resolveOrdUrl('ord://imported/songs/ESCAPE-SET/FILE.TXT', roots), 403);
  });

  it('never returns a path outside the area root', async () => {
    const attempts = [
      '..',
      '.',
      '%2e',
      '%2e%2e',
      '..%2f',
      '%2f..',
      '..%5c',
      '%5c..',
      '%c0%ae%c0%ae',
      '%uff0e%uff0e',
      '%ef%bc%8e%ef%bc%8e',
      '....',
      '..;',
      '..%00',
      '%2e%2e%c0%af',
    ];
    for (const a of attempts) {
      for (const b of attempts) {
        const result = await resolveOrdUrl(`${set}/${a}/${b}/outside.txt`, roots);
        if (result.ok) {
          expect(path.relative(roots.songs, result.filePath).startsWith('..')).toBe(false);
        }
      }
    }
  });
});

describe('resolveOrdUrl with a root that is not in canonical form', () => {
  // A folder reached through a link or a Windows 8.3 short name differs from
  // its real path; files must still resolve, and links must still not escape.
  it('serves files below a root given through a link, and still refuses escapes', async (context) => {
    const link = path.join(base, 'root-link');
    if (!(await tryLink(path.join(base, 'library'), link, 'junction'))) {
      context.skip('needs the right to make a link');
    }
    const viaLink = { ...roots, songs: path.join(link, 'songs') };
    const ok = await resolveOrdUrl(
      'ord://imported/songs/123%20Artist%20-%20Title/Audio.MP3',
      viaLink,
    );
    expectFile(ok, 'library', 'songs', '123 Artist - Title', 'Audio.MP3');
    const escaped = await resolveOrdUrl(
      'ord://imported/songs/123%20Artist%20-%20Title/..%2f..%2f..%2fx',
      viaLink,
    );
    expect(escaped.ok).toBe(false);
  });
});
