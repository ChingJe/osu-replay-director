import { createHash } from 'node:crypto';
import { readFile, readdir, rm, utimes } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PictureAnswer } from '@ord/core';
import { SVG_FILE, solidPng } from '../../../../test-support/images.ts';
import { resolveOrdUrl } from '../../src/ord-url.ts';
import { PictureStore } from '../../src/osu-api/pictures.ts';
import { ApiCache } from '../../src/osu-api/cache.ts';
import type { CacheEntry, CacheKind } from '../../src/osu-api/cache.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';
import { FakeClock, flush } from './fake-clock.ts';
import { FakeWebsite } from './fake-website.ts';
import type { Answer } from './fake-website.ts';
import { nextTurn, quietFor, until } from '../../../../test-support/timing.ts';

/**
 * What the tests of a shared write watch and steer: the targets of the atomic writes made, in
 * order; an error the next writes fail with; and a hold on the looks for a picture's file (the
 * first thing each download does after its answer), which keeps every look from ending until
 * `lookLimit` of them have been made, so that all of those downloads decide to write before any
 * write can have begun.
 */
const written = vi.hoisted(() => ({
  targets: [] as string[],
  failure: null as Error | null,
  lookLimit: 0,
  looks: 0,
  openLooks: () => {},
  looksOpen: Promise.resolve(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...original,
    utimes: async (...args: Parameters<typeof original.utimes>) => {
      // Looks at a picture file are `utimes` calls; the result is known before the hold begins.
      const held = written.lookLimit > 0 && String(args[0]).endsWith('.png');
      const outcome = await original.utimes(...args).then(
        () => null,
        (error: unknown) => ({ error }),
      );
      if (held && ++written.looks >= written.lookLimit) written.openLooks();
      if (held) await written.looksOpen;
      if (outcome !== null) throw outcome.error;
    },
  };
});

vi.mock('../../src/fs/atomic-write.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/fs/atomic-write.ts')>();
  return {
    ...original,
    writeFileAtomic: async (...args: Parameters<typeof original.writeFileAtomic>) => {
      written.targets.push(args[0]);
      if (written.failure !== null) throw written.failure;
      return original.writeFileAtomic(...args);
    },
  };
});

const PICTURE = solidPng(4, 4, [200, 40, 40, 255]);
const SHA256 = createHash('sha256').update(PICTURE).digest('hex');
const ADDRESS = 'https://a.ppy.sh/6000001?1700000000.png';

let root: string;
let folder: string;
let website: FakeWebsite;
let clock: FakeClock;
let cache: ApiCache;
let logs: string[];

/**
 * An API cache that keeps its entries in memory. The tests of many downloads use it so that the
 * time they take does not depend on how fast the disk writes a cache file for each download
 * (a virus scanner on Windows can hold each new file for a second).
 */
class MemoryCache extends ApiCache {
  private readonly entries = new Map<string, unknown>();

  override async get<T>(kind: CacheKind, key: string): Promise<CacheEntry<T> | null> {
    const name = `${kind}:${key}`;
    return this.entries.has(name) ? { value: this.entries.get(name) as T, storedAt: 0 } : null;
  }

  override async set(kind: CacheKind, key: string, value: unknown): Promise<void> {
    this.entries.set(`${kind}:${key}`, value);
  }
}

function store(limits: Partial<ConstructorParameters<typeof PictureStore>[0]> = {}): PictureStore {
  return new PictureStore({
    cache,
    ...limits,
    folder,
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
  folder = path.join(root, 'osu-api', 'pictures');
  website = new FakeWebsite();
  clock = new FakeClock();
  cache = new ApiCache({ folder: path.join(root, 'osu-api'), now: clock.now });
  logs = [];
  written.targets.length = 0;
  written.failure = null;
  written.lookLimit = 0;
  written.looks = 0;
});

afterEach(() => removeTempRoot(root));

describe('PictureStore', () => {
  describe('with an end its caller sets', () => {
    const OTHER = `${ADDRESS}&v=2`;

    it('gives at the end what has come, null for the rest, and keeps what comes later', async () => {
      let answerNow = (): void => {};
      const slow = new Promise<void>((resolve) => {
        answerNow = resolve;
      });
      website.on(`GET ${ADDRESS}`, picture());
      website.on(`GET ${OTHER}`, async () => {
        await slow;
        return picture();
      });
      const pictures = store({ sleep: clock.sleep });
      await pictures.download([ADDRESS]);
      const heard = vi.fn();
      const asked = pictures.download([ADDRESS, OTHER], 5_000).finally(heard);
      await until(() => pictureRequests().length === 2 && clock.sleepers > 0);
      await clock.advance(4_999);
      expect(heard).not.toHaveBeenCalled();
      await clock.advance(1);
      expect(await asked).toEqual([SHA256, null]);
      const later = pictures.download([OTHER], 5_000);
      answerNow();
      expect(await later).toEqual([SHA256]);
      expect(pictureRequests()).toEqual([ADDRESS, OTHER]);
      expect(clock.sleepers).toBe(0);
    });

    it('gives the kept ones to a caller without any time left', async () => {
      website.on(`GET ${ADDRESS}`, picture());
      const pictures = store({ sleep: clock.sleep });
      await pictures.download([ADDRESS]);
      const asked = pictures.download([ADDRESS], 0);
      await clock.advance(0);
      expect(await asked).toEqual([SHA256]);
    });

    /** `count` addresses of a host that takes 15 s to say that it has no picture there. */
    function slowHost(first: number, count: number): string[] {
      const addresses = Array.from(
        { length: count },
        (_, n) => `https://a.ppy.sh/${first + n}.png`,
      );
      for (const address of addresses) {
        website.on(`GET ${address}`, async () => {
          await clock.sleep(15_000);
          return { status: 404 };
        });
      }
      return addresses;
    }
    const slowStore = () => store({ cache: new MemoryCache({ folder }), sleep: clock.sleep });
    const lost = (answers: PictureAnswer[]) => answers.filter((answer) => answer === null).length;
    async function after(ms: number, asked: Promise<PictureAnswer[]>): Promise<PictureAnswer[]> {
      await until(() => clock.sleepers > 0);
      for (let passed = 0; passed < ms; passed += 5000) {
        await clock.advance(5000);
        // Nothing is written to the disk: the next downloads start within the turn.
        await nextTurn();
      }
      return asked;
    }

    it('gives up what has not started at the end, so that the next caller has all of its time', async () => {
      const pictures = slowStore();
      for (const first of [1000, 2000, 3000]) {
        const addresses = slowHost(first, 40);
        const answers = await after(35_000, pictures.download(addresses, 35_000));
        // Two rounds of eight; a later caller waits for the end of the one under way before it.
        expect(lost(answers)).toBe(first === 1000 ? 24 : 32);
      }
      expect(pictureRequests()).toHaveLength(24 + 16 + 16);
    });

    it('gives up nothing that another caller still waits for', async () => {
      const pictures = slowStore();
      const addresses = slowHost(1000, 24);
      const hurried = pictures.download(addresses, 20_000);
      const patient = pictures.download(addresses);
      expect(lost(await after(20_000, hurried))).toBe(16);
      expect(await after(40_000, patient)).toEqual(addresses.map(() => false));
      expect(pictureRequests()).toHaveLength(24);
    });
  });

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
      'ord://picture/1',
      // Other folders of the assets host, and ways out of the ones that are listed.
      'https://assets.ppy.sh/',
      'https://assets.ppy.sh/other/1.png',
      'https://assets.ppy.sh/user-profile-covers/../secret.png',
      'https://assets.ppy.sh/beatmaps/abc/covers/card.jpg',
      'https://assets.ppy.sh@elsewhere.example/profile-badges/1.png',
      'https://assets.ppy.sh:8443/profile-badges/1.png',
    ];
    expect(await store().download(elsewhere)).toEqual(elsewhere.map(() => null));
    website.on(`GET ${ADDRESS}`, {
      status: 302,
      headers: { Location: 'https://elsewhere.example/a.png' },
    });
    expect(await store().download([ADDRESS])).toEqual([null]);
    expect(pictureRequests()).toEqual([ADDRESS]);
  });

  it('downloads the website’s covers, badges and beatmap covers like profile pictures', async () => {
    const addresses = [
      'https://assets.ppy.sh/user-cover-presets/1/example.jpeg',
      'https://assets.ppy.sh/user-profile-covers/7/example.png',
      'https://assets.ppy.sh/profile-badges/example@2x.png',
      'https://assets.ppy.sh/beatmaps/3001/covers/card.jpg?1700000000',
    ];
    for (const address of addresses) website.on(`GET ${address}`, picture());
    expect(await store().download(addresses)).toEqual(addresses.map(() => SHA256));
    // The downloads run side by side, so the requests arrive in no fixed order.
    expect(pictureRequests().sort()).toEqual([...addresses].sort());
    expect(website.sent.every((sent) => sent.headers.Authorization === undefined)).toBe(true);
    expect(logs).toEqual([]);
  });

  it('lets a profile cover be 4 MB, and refuses it above, and every other picture above 2 MB', async () => {
    const big = (size: number): Uint8Array => {
      const bytes = new Uint8Array(size);
      bytes.set(PICTURE);
      return bytes;
    };
    const cover = 'https://assets.ppy.sh/user-profile-covers/7/example.png';
    const badge = 'https://assets.ppy.sh/profile-badges/example.png';
    const card = 'https://assets.ppy.sh/beatmaps/3001/covers/card.jpg';
    // A real image padded with trailing bytes is still the picture it starts as.
    website.on(`GET ${cover}`, picture(big(4 * 1024 * 1024)));
    website.on(`GET ${badge}`, picture(big(2 * 1024 * 1024 + 1)));
    website.on(`GET ${card}`, picture(big(2 * 1024 * 1024 + 1)));
    website.on(`GET ${ADDRESS}`, picture(big(2 * 1024 * 1024 + 1)));
    const [coverSha, badgeSha, cardSha, avatarSha] = await store().download([
      cover,
      badge,
      card,
      ADDRESS,
    ]);
    expect(typeof coverSha).toBe('string');
    expect([badgeSha, cardSha, avatarSha]).toEqual([null, null, null]);
    website.on(`GET ${cover}`, picture(big(4 * 1024 * 1024 + 1)));
    const tooLarge = 'https://assets.ppy.sh/user-cover-presets/2/large.jpeg';
    website.on(`GET ${tooLarge}`, picture(big(4 * 1024 * 1024 + 1)));
    expect(await store().download([tooLarge])).toEqual([null]);
    // Declared too large before a byte is read.
    const declared = 'https://assets.ppy.sh/user-cover-presets/3/declared.jpeg';
    website.on(`GET ${declared}`, picture(PICTURE, { 'Content-Length': String(5 * 1024 * 1024) }));
    expect(await store().download([declared])).toEqual([null]);
  });

  it('follows a redirect from a picture to another of the allowed folders, and no further', async () => {
    const from = 'https://assets.ppy.sh/user-cover-presets/1/old.jpeg';
    const to = 'https://assets.ppy.sh/user-profile-covers/7/new.jpeg';
    website.on(`GET ${from}`, { status: 302, headers: { Location: to } });
    website.on(`GET ${to}`, picture());
    expect(await store().download([from])).toEqual([SHA256]);
    const out = 'https://assets.ppy.sh/profile-badges/moved.png';
    website.on(`GET ${out}`, {
      status: 302,
      headers: { Location: 'https://assets.ppy.sh/private/secret.png' },
    });
    expect(await store().download([out])).toEqual([null]);
    expect(pictureRequests()).not.toContain('https://assets.ppy.sh/private/secret.png');
  });

  it('limits a picture by the address it is finally read from, after a redirect', async () => {
    const big = new Uint8Array(3 * 1024 * 1024);
    big.set(PICTURE);
    const avatar = 'https://a.ppy.sh/6000001.png';
    const cover = 'https://assets.ppy.sh/user-profile-covers/7/new.jpeg';
    website.on(`GET ${avatar}`, { status: 302, headers: { Location: cover } });
    website.on(`GET ${cover}`, picture(big));
    // 3 MB is more than an avatar may be and less than a cover may.
    expect(typeof (await store().download([avatar]))[0]).toBe('string');
    // And the other way round: a cover that is sent to an avatar's address is limited as one.
    const back = 'https://assets.ppy.sh/user-cover-presets/1/back.jpeg';
    const small = 'https://a.ppy.sh/6000002.png';
    website.on(`GET ${back}`, { status: 302, headers: { Location: small } });
    website.on(`GET ${small}`, picture(big));
    expect(await store().download([back])).toEqual([null]);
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
    expect(await readdir(folder).catch(() => [])).toEqual([]);
    website.on('GET https://a.ppy.sh/5.png', picture());
    expect(await store().download(['https://a.ppy.sh/5.png'])).toEqual([SHA256]);
    expect(logs.length).toBe(cases.length);
  });

  it('tells an address the host has no picture at, and remembers it', async () => {
    website.on(`GET ${ADDRESS}`, { status: 404 });
    expect(await store().download([ADDRESS])).toEqual([false]);
    expect(await store().download([ADDRESS])).toEqual([false]);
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

  it('downloads eight at a time, each address once however often asked', async () => {
    let running = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const addresses = Array.from({ length: 20 }, (_, index) => `https://a.ppy.sh/${index}.png`);
    for (const address of addresses) {
      website.on(`GET ${address}`, async () => {
        running++;
        most = Math.max(most, running);
        await new Promise<void>((resolve) => releases.push(resolve));
        running--;
        return picture();
      });
    }
    const pictures = store({ cache: new MemoryCache({ folder }) });
    const first = pictures.download(addresses);
    const second = pictures.download(addresses.slice(0, 3));
    const allAsked = (): boolean => pictureRequests().length === addresses.length;
    // Each time as many as may are under way (or all were asked for), they are let finish.
    while (!allAsked() || running > 0) {
      await until(() => running === 8 || allAsked(), {
        what: 'Eight downloads under way, or every address asked for',
      });
      for (const release of releases.splice(0)) release();
      await nextTurn();
    }
    expect(await first).toEqual(addresses.map(() => SHA256));
    expect(await second).toEqual([SHA256, SHA256, SHA256]);
    expect(most).toBe(8);
    expect(pictureRequests()).toHaveLength(addresses.length);
  });

  /**
   * Eight addresses that answer with the same picture; a download of them is under way, and every
   * one of its eight downloads has found no file for the picture and goes on to write it.
   */
  async function eightToWrite(): Promise<{
    addresses: string[];
    pictures: PictureStore;
    all: Promise<PictureAnswer[]>;
  }> {
    const addresses = Array.from({ length: 8 }, (_, n) => `https://a.ppy.sh/${6400000 + n}?1.png`);
    for (const address of addresses) website.on(`GET ${address}`, picture());
    written.lookLimit = addresses.length;
    written.looksOpen = new Promise<void>((resolve) => {
      written.openLooks = resolve;
    });
    const pictures = store({ cache: new MemoryCache({ folder }) });
    const all = pictures.download(addresses);
    await until(() => written.looks === addresses.length, {
      what: 'Every download to have looked for the picture’s file',
    });
    return { addresses, pictures, all };
  }

  const filesWritten = (): string[] =>
    written.targets.filter((target) => path.dirname(target) === folder);

  it('writes the file of a picture once when downloads of the same bytes meet at the write', async () => {
    const { all } = await eightToWrite();
    expect(await all).toEqual(Array.from({ length: 8 }, () => SHA256));
    expect(filesWritten()).toEqual([path.join(folder, `${SHA256}.png`)]);
  });

  it('gives null to every download waiting for a write that fails, and writes the file again later', async () => {
    written.failure = new Error('the disk is full');
    const { addresses, pictures, all } = await eightToWrite();
    expect(await all).toEqual(addresses.map(() => null));
    expect(filesWritten()).toHaveLength(1);
    expect(logs).toHaveLength(addresses.length);
    expect(await readdir(folder).catch(() => [])).toEqual([]);
    // Nothing was remembered of the failed ones: the same bytes are fetched and written again.
    written.failure = null;
    written.lookLimit = 0;
    expect(await pictures.download([addresses[0]!])).toEqual([SHA256]);
    expect(filesWritten()).toHaveLength(2);
    expect(await readdir(folder)).toEqual([`${SHA256}.png`]);
  });

  it('never runs more than eight downloads, whenever a newcomer comes', async () => {
    // Two downloads end at once while others wait, and a newcomer comes `hops` turns later: it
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
      const all = Array.from({ length: 12 }, work);
      await nextTurn();
      expect(running).toBe(8);
      const [first, second] = gates.splice(0, 2);
      first!();
      second!();
      for (let hop = 0; hop < hops; hop++) await Promise.resolve();
      all.push(work());
      for (let turn = 0; turn < 50 && running + gates.length > 0; turn++) {
        await nextTurn();
        for (const release of gates.splice(0)) release();
      }
      await Promise.all(all);
      expect(most, `newcomer after ${hops} turns`).toBe(8);
    }
  });

  it('gives up the downloads of a request once the host cannot be reached', async () => {
    const addresses = Array.from({ length: 20 }, (_, index) => `https://a.ppy.sh/${index}.png`);
    website.offline = new TypeError('fetch failed');
    expect(await store().download(addresses)).toEqual(addresses.map(() => null));
    // At most the eight under way when the first failed; none of the others was tried.
    expect(pictureRequests().length).toBeGreaterThanOrEqual(1);
    expect(pictureRequests().length).toBeLessThanOrEqual(8);
    website.offline = null;
    website.on(`GET ${addresses[0]}`, picture());
    expect(await store().download([addresses[0]!])).toEqual([SHA256]);
  });

  it('downloads a leaderboard of avatars at the default limit without waiting', async () => {
    const addresses = Array.from({ length: 69 }, (_, n) => `https://a.ppy.sh/${6300000 + n}?1.png`);
    for (const address of addresses) website.on(`GET ${address}`, picture());
    const pictures = store({
      cache: new MemoryCache({ folder }),
      now: clock.now,
      sleep: clock.sleep,
    });
    const hashes = await pictures.download(addresses);
    expect(hashes).toEqual(addresses.map(() => SHA256));
    expect(clock.sleepers).toBe(0);
  });

  it('spreads more pictures than a set limit over the minutes and loses none', async () => {
    const addresses = Array.from({ length: 69 }, (_, n) => `https://a.ppy.sh/${6100000 + n}?1.png`);
    for (const address of addresses) website.on(`GET ${address}`, picture());
    const pictures = store({
      cache: new MemoryCache({ folder }),
      now: clock.now,
      sleep: clock.sleep,
      maxPerMinute: 60,
    });
    let done = false;
    const all = pictures.download(addresses).then((hashes) => {
      done = true;
      return hashes;
    });
    await flush();
    // Sixty start at once; the other nine wait for the minute to pass, eight of them holding the
    // eight places of downloads under way.
    await until(() => pictureRequests().length === 60 && clock.sleepers === 8, {
      what: 'Sixty downloads started and the others waiting for the minute',
    });
    await clock.advance(30_000);
    // The pictures waiting for the minute must not go out early.
    await quietFor(50);
    expect(done).toBe(false);
    expect(pictureRequests()).toHaveLength(60);
    await clock.advance(31_000);
    const hashes = await all;
    expect(hashes).toEqual(addresses.map(() => SHA256));
    expect(pictureRequests()).toHaveLength(69);
    expect(logs).toEqual([]);
  });

  it('gives a picture up, like a failed one, when the wait would be too long', async () => {
    const addresses = Array.from({ length: 5 }, (_, n) => `https://a.ppy.sh/${6200000 + n}?1.png`);
    for (const address of addresses) website.on(`GET ${address}`, picture());
    const pictures = store({ now: clock.now, sleep: clock.sleep, maxPerMinute: 1 });
    const all = pictures.download(addresses);
    await flush();
    await until(() => pictureRequests().length === 1);
    await clock.advance(60_000);
    await until(() => pictureRequests().length === 2);
    await clock.advance(60_000);
    const hashes = await all;
    // One at once, one after a minute, one after two; the others would wait more than two minutes.
    expect(hashes.filter((hash) => hash !== null)).toHaveLength(3);
    expect(logs.join('\n')).toContain('too many waiting');
  });

  it('waits a minute at most when the computer’s clock is set back', async () => {
    const [first, second] = ['https://a.ppy.sh/6000021?1.png', 'https://a.ppy.sh/6000022?1.png'];
    website.on(`GET ${first}`, picture());
    website.on(`GET ${second}`, picture());
    const waits: number[] = [];
    let time = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => time);
    try {
      const pictures = store({ maxPerMinute: 1, sleep: async (ms) => void waits.push(ms) });
      expect(await pictures.download([first!])).toEqual([SHA256]);
      time -= 3600_000;
      expect(await pictures.download([second!])).toEqual([SHA256]);
    } finally {
      now.mockRestore();
    }
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeLessThanOrEqual(60_000);
  });

  it('stops downloading once a session has taken its bytes, but serves what is kept', async () => {
    const [a, b] = ['https://a.ppy.sh/6000011?1.png', 'https://a.ppy.sh/6000012?1.png'];
    website.on(`GET ${a}`, picture());
    website.on(`GET ${b}`, picture());
    const pictures = store({ maxBytes: PICTURE.length });
    expect(await pictures.download([a!])).toEqual([SHA256]);
    expect(await pictures.download([b!])).toEqual([null]);
    expect(await pictures.download([a!])).toEqual([SHA256]);
    expect(pictureRequests()).toEqual([a]);
    expect(logs.join('\n')).toContain('size limit');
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

  it('serves a kept picture as ord://picture/<sha256>, by the hash alone', async () => {
    website.on(`GET ${ADDRESS}`, picture());
    await store().download([ADDRESS]);
    const roots = {
      songs: root,
      skins: root,
      replays: root,
      assets: path.join(root, 'assets'),
      pictures: folder,
      builtinSkins: root,
      app: null,
      local: null,
      // The pictures are the cache's, not the library's: served while the library moves.
      importedUnavailable: () => true,
    };
    expect(await resolveOrdUrl(`ord://picture/${SHA256}`, roots)).toEqual({
      ok: true,
      filePath: expect.stringMatching(new RegExp(`${SHA256}\\.png$`)),
    });
    for (const url of [
      `ord://picture/${SHA256}.png`,
      `ord://picture/${SHA256.toUpperCase()}`,
      `ord://picture/${'b'.repeat(64)}`,
      `ord://picture/x/${SHA256}`,
      'ord://picture/..%2F..%2Fsecret',
    ]) {
      expect((await resolveOrdUrl(url, roots)).ok, url).toBe(false);
    }
  });
});
