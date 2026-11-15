import { mkdir, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LogFile } from '../src/logging/log-file.ts';
import { redact } from '../src/logging/redact.ts';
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

describe('redact', () => {
  it('leaves an ordinary line alone, paths included', () => {
    const line = 'Importing /home/me/Videos/clip.mov failed while converting (NO_SPACE).';
    expect(redact(line)).toBe(line);
  });

  it.each([
    ['an OAuth code in a redirect', 'GET /cb?state=ok&code=AbC123xyz789&x=1', 'AbC123xyz789'],
    ['a refresh token in a query', 'POST /token?refresh_token=r-1234567890&a=b', 'r-1234567890'],
    ['an id token', 'id_token=eyJhbGciOi.payload.sig', 'eyJhbGciOi'],
    ['an access token in a fragment', 'http://x/#access_token=tok987654321&type=bearer', 'tok987654321'],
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

  it('hides the secrets of an entry from the page, which arrives as free text', () => {
    const folderOfLog = folder;
    const log = new LogFile({ folder: folderOfLog });
    // What the handler of `app.log` passes: a prefixed message and a detail string.
    log.write('error', '[page] sign-in failed', 'GET /cb?code=PageCode12345\nCookie: a=PageCookie99');
    return readFile(path.join(folderOfLog, 'ord.log'), 'utf8').then((text) => {
      expect(text).not.toContain('PageCode12345');
      expect(text).not.toContain('PageCookie99');
    });
  });
});
