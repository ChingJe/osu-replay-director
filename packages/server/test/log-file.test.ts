import { mkdir, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as nodeFs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOG_HARD_LIMIT_FACTOR,
  LogFile,
  MAX_SUPPRESSED_REPEATS,
  ROTATE_RETRY_MS,
} from '../src/logging/log-file.ts';
import type { LogFs } from '../src/logging/log-file.ts';
import { createEntryLimit } from '../src/logging/entry-limit.ts';
import { homeFolderHider, redact } from '../src/logging/redact.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let folder: string;
let root: string;

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'logs');
});

afterEach(async () => {
  await removeTempRoot(root);
});

const names = async (): Promise<string[]> => (await readdir(folder)).sort();

describe('the log file', () => {
  it('writes entries with the time and level, an error with its stack and cause', async () => {
    const log = new LogFile({ folder, now: () => Date.UTC(2026, 10, 15, 12, 0, 0) });
    log.write('warn', 'Importing a.mp4 failed.');
    log.write('error', 'Broke.', new Error('outer', { cause: new Error('inner') }));
    const text = await readFile(path.join(folder, 'ord.log'), 'utf8');
    expect(text).toContain('2026-11-15T12:00:00.000Z WARN  Importing a.mp4 failed.\n');
    expect(text).toContain('ERROR Broke.');
    expect(text).toContain('Error: outer');
    expect(text).toContain('Caused by: Error: inner');
  });

  it('writes the home folder as ~, in every spelling, and only as a whole folder name', async () => {
    const home = path.join(root, 'ann');
    const log = new LogFile({ folder, home });
    log.write('warn', `Could not read ${path.join(home, 'Songs', 'a.osu')}.`);
    log.write('warn', `Moved to ${home.replaceAll('\\', '/')}/Videos and ${home}2/other`);
    log.write('error', 'x', new Error(JSON.stringify({ file: path.join(home, 'x.osr') })));
    const text = await readFile(path.join(folder, 'ord.log'), 'utf8');
    expect(text).not.toContain(`${home}/`);
    expect(text).not.toContain(`${home}${path.sep}`);
    expect(text).toContain(`Could not read ${path.join('~', 'Songs', 'a.osu')}.`);
    expect(text).toContain('Moved to ~/Videos');
    // Another folder that merely starts with the same letters stays as it is.
    expect(text).toContain(`${home}2/other`);
    expect(text).toContain('"file":"~');
  });

  it('never writes a secret, whatever put it in the text', async () => {
    const log = new LogFile({ folder });
    log.write('error', 'Request failed with Authorization: Bearer abcdef123456 for the API.');
    log.write('warn', 'body client_secret=hunter2hunter2&grant_type=client_credentials');
    log.write('warn', 'x', new Error('{"access_token":"tok-1234567890","password": "pw"}'));
    const text = await readFile(path.join(folder, 'ord.log'), 'utf8');
    for (const secret of ['abcdef123456', 'hunter2hunter2', 'tok-1234567890', '"pw"']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('<hidden>');
    // The rest of the line stays readable.
    expect(text).toContain('grant_type=client_credentials');
  });

  it('rotates at the size limit, keeping the newest files and no more than the limit', async () => {
    const log = new LogFile({ folder, maxFileBytes: 200, maxFiles: 3 });
    for (let index = 0; index < 20; index++) log.write('warn', `entry ${index} ${'x'.repeat(60)}`);
    expect(await names()).toEqual(['ord.1.log', 'ord.2.log', 'ord.log']);
    for (const name of await names()) {
      expect((await stat(path.join(folder, name))).size).toBeLessThanOrEqual(200);
    }
    // The newest entry is in the current file, the oldest ones are gone.
    expect(await readFile(path.join(folder, 'ord.log'), 'utf8')).toContain('entry 19');
    const all = (
      await Promise.all((await names()).map((n) => readFile(path.join(folder, n), 'utf8')))
    ).join('');
    expect(all).not.toContain('entry 0 ');
  });

  it('continues in the file that is there when the application starts again', async () => {
    new LogFile({ folder }).write('warn', 'first run');
    new LogFile({ folder }).write('warn', 'second run');
    const text = await readFile(path.join(folder, 'ord.log'), 'utf8');
    expect(text.indexOf('first run')).toBeLessThan(text.indexOf('second run'));
  });

  it('deletes files not written for 30 days when it prunes, and keeps the others and other files', async () => {
    await mkdir(folder, { recursive: true });
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    for (const [name, age] of [
      ['ord.log', 1],
      ['ord.1.log', 29],
      ['ord.2.log', 31],
      ['ord.3.log', 90],
      ['notes.txt', 90],
    ] as const) {
      const file = path.join(folder, name);
      await writeFile(file, 'x');
      await utimes(file, new Date(now - age * day), new Date(now - age * day));
    }
    new LogFile({ folder, now: () => now }).prune();
    expect(await names()).toEqual(['notes.txt', 'ord.1.log', 'ord.log']);
  });

  it('never throws when the folder cannot be used', () => {
    const log = new LogFile({ folder: path.join(root, 'file', '\0bad') });
    expect(() => log.write('error', 'nothing to write to')).not.toThrow();
    expect(() => log.prune()).not.toThrow();
  });
});

describe('collapsing identical entries', () => {
  const read = (): Promise<string> => readFile(path.join(folder, 'ord.log'), 'utf8');

  it('writes an entry once and counts the identical ones after it, written when another comes', async () => {
    const log = new LogFile({ folder });
    for (let index = 0; index < 50; index++) log.write('error', 'The same failure.');
    log.write('error', 'Another failure.');
    const text = await read();
    expect(text.match(/The same failure\./g)).toHaveLength(1);
    expect(text).toContain('(the entry above repeated 49 more times)');
    expect(text.indexOf('repeated 49')).toBeLessThan(text.indexOf('Another failure.'));
  });

  it('does not collapse entries that differ in level or text, or ones with something between', async () => {
    const log = new LogFile({ folder });
    log.write('warn', 'a');
    log.write('error', 'a');
    log.write('error', 'b');
    log.write('error', 'a');
    expect((await read()).match(/ (?:WARN|ERROR) /g)).toHaveLength(4);
    expect(await read()).not.toContain('repeated');
  });

  it('writes the count when asked to flush, and every so many repeats of a loop', async () => {
    const log = new LogFile({ folder });
    log.write('warn', 'loop');
    log.write('warn', 'loop');
    log.write('warn', 'loop');
    log.flush();
    expect(await read()).toContain('repeated 2 more times');
    for (let index = 0; index < MAX_SUPPRESSED_REPEATS; index++) log.write('warn', 'loop');
    expect(await read()).toContain(`repeated ${MAX_SUPPRESSED_REPEATS} more times`);
  });

  it('collapses entries that only differ before the secrets are taken out', async () => {
    const log = new LogFile({ folder });
    log.write('warn', 'x token=aaaaaaaa');
    log.write('warn', 'x token=bbbbbbbb');
    log.flush();
    expect(await read()).toContain('repeated 1 more times');
  });
});

describe('rotation that fails', () => {
  /** A `fs` whose renames of `ord.log` (and, when set, removals) fail, as a locked file does on Windows. */
  const lockedFs = (state: { locked: boolean; calls: string[] }): LogFs => ({
    ...nodeFs,
    renameSync: (from, to) => {
      state.calls.push(`rename ${path.basename(String(from))}`);
      if (state.locked) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      nodeFs.renameSync(from, to);
    },
    rmSync: (target, options) => {
      state.calls.push(`rm ${path.basename(String(target))}`);
      if (state.locked) throw Object.assign(new Error('busy'), { code: 'EPERM' });
      nodeFs.rmSync(target, options);
    },
  });
  const entry = (index: number): string => `entry ${index} ${'x'.repeat(40)}`;

  it('still writes the entry whose rotation failed, and rotates when the file is free again', async () => {
    let clock = 0;
    const state = { locked: true, calls: [] as string[] };
    const log = new LogFile({
      folder,
      maxFileBytes: 400,
      maxFiles: 3,
      now: () => clock,
      fs: lockedFs(state),
    });
    for (let index = 0; index < 8; index++) log.write('warn', entry(index));
    const names1 = await names();
    expect(names1).toEqual(['ord.log']);
    const text = await readFile(path.join(folder, 'ord.log'), 'utf8');
    // The entry that met the failed rotation was written, not dropped.
    expect(text).toContain('entry 7');
    state.locked = false;
    clock += ROTATE_RETRY_MS;
    log.write('warn', entry(8));
    expect(await names()).toEqual(['ord.1.log', 'ord.log']);
    expect(await readFile(path.join(folder, 'ord.log'), 'utf8')).toContain('entry 8');
    expect(await readFile(path.join(folder, 'ord.log'), 'utf8')).not.toContain('entry 7');
  });

  it('stops writing at the hard limit while the file cannot be rotated, and writes again after', async () => {
    let clock = 0;
    const state = { locked: true, calls: [] as string[] };
    const max = 400;
    const log = new LogFile({
      folder,
      maxFileBytes: max,
      maxFiles: 3,
      now: () => clock,
      fs: lockedFs(state),
    });
    for (let index = 0; index < 200; index++) log.write('warn', entry(index));
    const size = (await stat(path.join(folder, 'ord.log'))).size;
    expect(size).toBeLessThanOrEqual(max * LOG_HARD_LIMIT_FACTOR);
    expect(size).toBeGreaterThan(max);
    state.locked = false;
    clock += ROTATE_RETRY_MS;
    log.write('warn', 'after the lock');
    expect(await readFile(path.join(folder, 'ord.log'), 'utf8')).toContain('after the lock');
    expect((await stat(path.join(folder, 'ord.log'))).size).toBeLessThan(max);
  });

  it('does not try the rotation again before the pause is over', () => {
    let clock = 0;
    const state = { locked: true, calls: [] as string[] };
    const log = new LogFile({
      folder,
      maxFileBytes: 200,
      maxFiles: 3,
      now: () => clock,
      fs: lockedFs(state),
    });
    for (let index = 0; index < 4; index++) log.write('warn', entry(index));
    const attempts = state.calls.length;
    expect(attempts).toBeGreaterThan(0);
    for (let index = 4; index < 7; index++) log.write('warn', entry(index));
    expect(state.calls.length).toBe(attempts);
    clock += ROTATE_RETRY_MS;
    log.write('warn', entry(8));
    expect(state.calls.length).toBeGreaterThan(attempts);
  });

  it('never throws, whichever step of the rotation fails', () => {
    const failing: LogFs = {
      ...nodeFs,
      rmSync: () => {
        throw new Error('rm');
      },
      renameSync: () => {
        throw new Error('rename');
      },
    };
    const log = new LogFile({ folder, maxFileBytes: 100, maxFiles: 2, fs: failing });
    expect(() => {
      for (let index = 0; index < 20; index++) log.write('warn', entry(index));
    }).not.toThrow();
  });
});

describe('the allowance of entries from a page', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lets 20 entries a second through and tells once how many were dropped, even when nothing follows', () => {
    vi.useFakeTimers();
    const told: number[] = [];
    const limit = createEntryLimit((count) => told.push(count));
    let allowed = 0;
    for (let index = 0; index < 500; index++) if (limit.allow()) allowed++;
    expect(allowed).toBe(20);
    expect(told).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(told).toEqual([480]);
    // The next second has its own allowance.
    expect(limit.allow()).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(told).toEqual([480]);
  });
});

describe('the allowance of entries and the system clock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the next window although the system time was set back', () => {
    vi.useFakeTimers();
    const limit = createEntryLimit(() => {}, 2);
    expect(limit.allow()).toBe(true);
    expect(limit.allow()).toBe(true);
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(1000);
    expect(limit.allow()).toBe(true);
  });
});

describe('redact', () => {
  it('leaves an ordinary line alone, paths included', () => {
    const line = 'Importing /home/me/Videos/clip.mov failed while converting (NO_SPACE).';
    expect(redact(line)).toBe(line);
  });

  it.each([
    ['an OAuth code in a redirect', 'GET /cb?state=ok&code=AbC123xyz789&x=1', 'AbC123xyz789'],
    ['a refresh token in a query', 'POST /token?refresh_token=r-1234567890&a=b', 'r-1234567890'],
    ['an id token', 'id_token=eyJhbGciOi.payload.sig', 'eyJhbGciOi'],
    [
      'an access token in a fragment',
      'http://x/#access_token=tok987654321&type=bearer',
      'tok987654321',
    ],
    ['a Cookie header', 'Cookie: session=s3cr3tvalue; theme=dark', 's3cr3tvalue'],
    ['a Set-Cookie header', 'Set-Cookie: sid=zzTopSecret99; Path=/; HttpOnly', 'zzTopSecret99'],
    ['x-api-key', 'x-api-key: key-abcdef-123456', 'key-abcdef-123456'],
    ['api_key', 'https://h/p?api_key=abc123def456&q=1', 'abc123def456'],
    ['apikey', 'apikey=abc123def456', 'abc123def456'],
    ['client_secret', '{"client_secret":"cs-9876543210"}', 'cs-9876543210'],
    [
      'a whole Authorization header with commas and semicolons',
      'Authorization: Digest username="u", nonce="n0nce-secret"; response="r35p0nse"',
      'r35p0nse',
    ],
  ])('hides %s', (_name, line, secret) => {
    const clean = redact(line);
    expect(clean).not.toContain(secret);
    expect(clean).toContain('<hidden>');
  });

  it('keeps what follows the secret in a query string, and a plain exit code', () => {
    expect(redact('/cb?code=abc123&state=keepme')).toBe('/cb?code=<hidden>&state=keepme');
    expect(redact('ffmpeg exit code=1 after 3 s')).toBe('ffmpeg exit code=1 after 3 s');
  });

  it('hides a JSON code and a code at the start of a string, and keeps the rest of a JSON line', () => {
    expect(redact('{"code":"AbC123","state":"keep"}')).toBe('{"code":"<hidden>","state":"keep"}');
    expect(redact('code=AbC123&state=keep')).toBe('code=<hidden>&state=keep');
    expect(redact('exit code=1')).toBe('exit code=1');
    expect(redact('{"authorization":"Digest a=\\"b\\", c","path":"/x","n":1}')).toBe(
      '{"authorization":"<hidden>","path":"/x","n":1}',
    );
    expect(redact('{"Cookie":"sid=zz; a=b","path":"/x"}')).toBe(
      '{"Cookie":"<hidden>","path":"/x"}',
    );
    // An unquoted header still goes to the end of the line.
    expect(redact('Authorization: Digest a="b", c=d')).toBe('Authorization: <hidden>');
  });

  it('hides the secrets of an entry from the page, which arrives as free text', () => {
    const folderOfLog = folder;
    const log = new LogFile({ folder: folderOfLog });
    // What the handler of `app.log` passes: a prefixed message and a detail string.
    log.write(
      'error',
      '[page] sign-in failed',
      'GET /cb?code=PageCode12345\nCookie: a=PageCookie99',
    );
    return readFile(path.join(folderOfLog, 'ord.log'), 'utf8').then((text) => {
      expect(text).not.toContain('PageCode12345');
      expect(text).not.toContain('PageCookie99');
    });
  });
});

describe('homeFolderHider', () => {
  const home = 'C:\\Users\\Ann';

  it('finds a Windows home folder as written, with slashes, and inside a JSON string', () => {
    expect(homeFolderHider(home, true)('open C:\\Users\\Ann\\Videos\\a.mp4 now')).toBe(
      'open ~\\Videos\\a.mp4 now',
    );
    expect(homeFolderHider(home, true)('file:///C:/Users/Ann/Videos')).toBe('file:///~/Videos');
    expect(homeFolderHider(home, true)('{"p":"C:\\\\Users\\\\Ann\\\\x"}')).toBe('{"p":"~\\\\x"}');
  });

  it('ignores letter case only when asked, and never matches a longer name', () => {
    expect(homeFolderHider(home, true)('c:\\users\\ann\\x')).toBe('~\\x');
    expect(homeFolderHider(home, false)('c:\\users\\ann\\x')).toBe('c:\\users\\ann\\x');
    expect(homeFolderHider(home, true)('C:\\Users\\Anna\\x')).toBe('C:\\Users\\Anna\\x');
    expect(homeFolderHider('/', false)('/home/x')).toBe('/home/x');
    expect(homeFolderHider('/root/', false)('/root/x and /root')).toBe('~/x and ~');
  });
});
