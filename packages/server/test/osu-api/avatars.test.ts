import { createHash } from 'node:crypto';
import { readFile, readdir, rm, utimes } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SVG_FILE, solidPng } from '../../../../test-support/images.ts';
import { resolveOrdUrl } from '../../src/ord-url.ts';
import { AvatarStore } from '../../src/osu-api/avatars.ts';
import { ApiCache } from '../../src/osu-api/cache.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { FakeClock } from './fake-clock.ts';
import { FakeWebsite } from './fake-website.ts';
import type { Answer } from './fake-website.ts';

const PICTURE = solidPng(4, 4, [200, 40, 40, 255]);
const SHA256 = createHash('sha256').update(PICTURE).digest('hex');
const ADDRESS = 'https://a.ppy.sh/6000001?1700000000.png';

let root: string;
let folder: string;
let website: FakeWebsite;
let clock: FakeClock;
let cache: ApiCache;
let logs: string[];

function store(): AvatarStore {
  return new AvatarStore({
    folder,
    cache,
    fetch: website.fetch,
    log: (message) => logs.push(message),
  });
}

/** A picture's answer (its `Content-Type` says nothing of what it is: the bytes do). */
function picture(bytes: Uint8Array = PICTURE, headers: Record<string, string> = {}): Answer {
  return { bytes, headers: { 'Content-Type': 'image/jpeg', ...headers } };
}

/** The picture requests sent, by address. */
function pictureRequests(): string[] {
  return website.sent.map((sent) => sent.url.href);
}

beforeEach(async () => {
  root = await makeTempRoot();
  folder = path.join(root, 'osu-api', 'avatars');
  website = new FakeWebsite();
  clock = new FakeClock();
  cache = new ApiCache({ folder: path.join(root, 'osu-api'), now: clock.now });
  logs = [];
});

afterEach(() => removeTempRoot(root));

describe('AvatarStore', () => {
  it('downloads a picture without a token, keeps it by its hash and never again', async () => {
    website.on(`GET ${ADDRESS}`, picture());
    const pictures = store();
    expect(await pictures.download([ADDRESS])).toEqual([SHA256]);
    const [request] = website.sent;
    expect(request?.headers.Authorization).toBeUndefined();
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
    expect(new Uint8Array(await readFile(path.join(folder, `${SHA256}.png`)))).toEqual(PICTURE);
    // Kept: asked again (by another store too: the address is remembered on disk), not fetched.
    expect(await pictures.download([ADDRESS, ADDRESS])).toEqual([SHA256, SHA256]);
    expect(await store().download([ADDRESS])).toEqual([SHA256]);
    expect(pictureRequests()).toEqual([ADDRESS]);
    expect(logs).toEqual([]);
  });

  it('downloads a picture its file went from again', async () => {
    website.on(`GET ${ADDRESS}`, picture());
    await store().download([ADDRESS]);
    await rm(folder, { recursive: true });
    expect(await store().download([ADDRESS])).toEqual([SHA256]);
    expect(pictureRequests()).toEqual([ADDRESS, ADDRESS]);
  });

  it('keeps the same picture of two addresses once', async () => {
    const other = 'https://a.ppy.sh/6000002?1700000001.jpeg';
    website.on(`GET ${ADDRESS}`, picture());
    website.on(`GET ${other}`, picture());
    expect(await store().download([ADDRESS, other])).toEqual([SHA256, SHA256]);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('asks again after 30 days', async () => {
    website.on(`GET ${ADDRESS}`, picture());
    await store().download([ADDRESS]);
    await clock.advance(30 * 24 * 3600_000);
    await store().download([ADDRESS]);
    expect(pictureRequests()).toEqual([ADDRESS, ADDRESS]);
  });

  it('fetches nothing but the image host, nor follows redirects elsewhere', async () => {
    const elsewhere = [
      'https://elsewhere.example/a.png',
      'http://a.ppy.sh/1.png',
      'https://a.ppy.sh.example/1.png',
      'https://user@a.ppy.sh/1.png',
      'https://a.ppy.sh:8443/1.png',
      'https://a.ppy.sh/ 1.png',
      'ord://avatar/1',
    ];
    expect(await store().download(elsewhere)).toEqual(elsewhere.map(() => null));
    website.on(`GET ${ADDRESS}`, {
      status: 302,
      headers: { Location: 'https://elsewhere.example/a.png' },
    });
    expect(await store().download([ADDRESS])).toEqual([null]);
    expect(pictureRequests()).toEqual([ADDRESS]);
  });

  it('follows redirects within the image host, a few at most', async () => {
    const moved = 'https://a.ppy.sh/6000001.png';
    website.on(`GET ${ADDRESS}`, { status: 301, headers: { Location: '/6000001.png' } });
    website.on(`GET ${moved}`, picture());
    expect(await store().download([ADDRESS])).toEqual([SHA256]);
    const loop = 'https://a.ppy.sh/loop';
    website.on(`GET ${loop}`, { status: 302, headers: { Location: loop } });
    expect(await store().download([loop])).toEqual([null]);
    expect(pictureRequests().filter((url) => url === loop)).toHaveLength(3);
  });

  it('refuses what is no picture taken, whatever its type says, and large answers', async () => {
    const cases: Answer[] = [
      picture(SVG_FILE, { 'Content-Type': 'image/png' }),
      picture(new TextEncoder().encode('<html></html>')),
      picture(PICTURE.subarray(0, 40)),
      picture(new Uint8Array(2 * 1024 * 1024 + 1)),
      picture(PICTURE, { 'Content-Length': String(3 * 1024 * 1024) }),
      { status: 500 },
    ];
    for (const [index, answer] of cases.entries()) {
      const address = `https://a.ppy.sh/${index}.png`;
      website.on(`GET ${address}`, answer);
      expect(await store().download([address]), String(index)).toEqual([null]);
    }
    // Nothing is kept, and failures are tried again next time.
    await expect(readdir(folder)).rejects.toThrow();
    website.on('GET https://a.ppy.sh/5.png', picture());
    expect(await store().download(['https://a.ppy.sh/5.png'])).toEqual([SHA256]);
    expect(logs.length).toBe(cases.length);
  });

  it('remembers an address the host has no picture at', async () => {
    website.on(`GET ${ADDRESS}`, { status: 404 });
    expect(await store().download([ADDRESS])).toEqual([null]);
    expect(await store().download([ADDRESS])).toEqual([null]);
    expect(pictureRequests()).toEqual([ADDRESS]);
    // For a day only: then the host is asked again.
    await clock.advance(24 * 3600_000 - 1);
    await store().download([ADDRESS]);
    expect(pictureRequests()).toEqual([ADDRESS]);
    await clock.advance(1);
    website.on(`GET ${ADDRESS}`, picture());
    expect(await store().download([ADDRESS])).toEqual([SHA256]);
    expect(pictureRequests()).toEqual([ADDRESS, ADDRESS]);
  });

  it('downloads four at a time, each address once however often asked', async () => {
    let running = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const addresses = Array.from({ length: 10 }, (_, index) => `https://a.ppy.sh/${index}.png`);
    for (const address of addresses) {
      website.on(`GET ${address}`, async () => {
        running++;
        most = Math.max(most, running);
        await new Promise<void>((resolve) => releases.push(resolve));
        running--;
        return picture();
      });
    }
    const pictures = store();
    const first = pictures.download(addresses);
    const second = pictures.download(addresses.slice(0, 3));
    // Each time as many as may are under way (or all were asked for), they are let finish.
    for (let turn = 0; turn < 5000; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      const all = pictureRequests().length === addresses.length;
      if (all && running === 0) break;
      if (running === 4 || all) for (const release of releases.splice(0)) release();
    }
    expect(await first).toEqual(addresses.map(() => SHA256));
    expect(await second).toEqual([SHA256, SHA256, SHA256]);
    expect(most).toBe(4);
    expect(pictureRequests()).toHaveLength(addresses.length);
  });

  it('never runs more than four downloads, whenever a newcomer comes', async () => {
    // Two downloads end at once while two wait, and a newcomer comes `hops` turns later: it
    // must not take a slot the ended ones hand to those waiting.
    for (let hops = 0; hops < 12; hops++) {
      const turns = store() as unknown as { inTurn<T>(work: () => Promise<T>): Promise<T> };
      let running = 0;
      let most = 0;
      const gates: (() => void)[] = [];
      const work = () =>
        turns.inTurn(async () => {
          running++;
          most = Math.max(most, running);
          await new Promise<void>((resolve) => gates.push(resolve));
          running--;
        });
      const all = Array.from({ length: 6 }, work);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(running).toBe(4);
      const [first, second] = gates.splice(0, 2);
      first!();
      second!();
      for (let hop = 0; hop < hops; hop++) await Promise.resolve();
      all.push(work());
      for (let turn = 0; turn < 50 && running + gates.length > 0; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (const release of gates.splice(0)) release();
      }
      await Promise.all(all);
      expect(most, `newcomer after ${hops} turns`).toBe(4);
    }
  });

  it('gives up the downloads of a request once the host cannot be reached', async () => {
    const addresses = Array.from({ length: 12 }, (_, index) => `https://a.ppy.sh/${index}.png`);
    website.offline = new TypeError('fetch failed');
    expect(await store().download(addresses)).toEqual(addresses.map(() => null));
    // At most the four under way when the first failed; none of the others was tried.
    expect(pictureRequests().length).toBeGreaterThanOrEqual(1);
    expect(pictureRequests().length).toBeLessThanOrEqual(4);
    website.offline = null;
    website.on(`GET ${addresses[0]}`, picture());
    expect(await store().download([addresses[0]!])).toEqual([SHA256]);
  });

  it('deletes pictures unused for 60 days, but those a job draws, before downloading', async () => {
    const other = 'https://a.ppy.sh/6000002?1700000001.png';
    const second = solidPng(3, 3, [1, 2, 3, 255]);
    const secondSha = createHash('sha256').update(second).digest('hex');
    website.on(`GET ${ADDRESS}`, picture());
    website.on(`GET ${other}`, picture(second));
    const pictures = store();
    await pictures.download([ADDRESS, other]);
    const day = 24 * 3600_000;
    // A picture asked for again counts as used then: the first is renewed, the second not.
    const old = new Date(Date.now() - 61 * day);
    await utimes(path.join(folder, `${SHA256}.png`), old, old);
    await utimes(path.join(folder, `${secondSha}.png`), old, old);
    expect(await pictures.download([ADDRESS])).toEqual([SHA256]);
    // Kept while a job draws it.
    expect(await pictures.prune(async () => [secondSha])).toBe(0);
    expect(await pictures.prune(async () => [])).toBe(1);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
    // A download asked for while pruning waits for it, and finds the picture gone: fetched again.
    await utimes(path.join(folder, `${SHA256}.png`), old, old);
    const pruned = pictures.prune(async () => []);
    const again = pictures.download([ADDRESS]);
    expect(await pruned).toBe(1);
    expect(await again).toEqual([SHA256]);
    expect(pictureRequests().filter((url) => url === ADDRESS)).toHaveLength(2);
  });

  it('serves a kept picture as ord://avatar/<sha256>, by the hash alone', async () => {
    website.on(`GET ${ADDRESS}`, picture());
    await store().download([ADDRESS]);
    const roots = {
      songs: root,
      skins: root,
      replays: root,
      assets: path.join(root, 'assets'),
      avatars: folder,
      builtinSkins: root,
      app: null,
      local: null,
      // The pictures are the cache's, not the library's: served while the library moves.
      importedUnavailable: () => true,
    };
    expect(await resolveOrdUrl(`ord://avatar/${SHA256}`, roots)).toEqual({
      ok: true,
      filePath: expect.stringMatching(new RegExp(`${SHA256}\\.png$`)),
    });
    for (const url of [
      `ord://avatar/${SHA256}.png`,
      `ord://avatar/${SHA256.toUpperCase()}`,
      `ord://avatar/${'b'.repeat(64)}`,
      `ord://avatar/x/${SHA256}`,
      'ord://avatar/..%2F..%2Fsecret',
    ]) {
      expect((await resolveOrdUrl(url, roots)).ok, url).toBe(false);
    }
  });
});
