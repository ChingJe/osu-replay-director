import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrdRoots } from '@ord/server';
import { BOOT_THEME_PATH, createEarlyProtocolHandler } from '../src/app/early-protocol.ts';
import type { OrdRequestOptions } from '../src/app/protocol.ts';
import { createStartupGate } from '../src/app/startup-gate.ts';

let base: string;
let roots: OrdRoots;

beforeAll(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), 'ord-early-protocol-test-'));
  await mkdir(path.join(base, 'web', 'assets'), { recursive: true });
  await writeFile(path.join(base, 'web', 'index.html'), '<p>page</p>');
  await writeFile(path.join(base, 'web', 'assets', 'main.js'), 'main');
  await mkdir(path.join(base, 'library', 'songs', 'set'), { recursive: true });
  await writeFile(path.join(base, 'library', 'songs', 'set', 'Audio.mp3'), 'song');
  roots = {
    songs: path.join(base, 'library', 'songs'),
    skins: path.join(base, 'library', 'skins'),
    replays: path.join(base, 'library', 'replays'),
    assets: path.join(base, 'library', 'assets'),
    pictures: path.join(base, 'cache', 'pictures'),
    builtinSkins: path.join(base, 'builtin'),
    app: path.join(base, 'web'),
    local: null,
  };
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(webDist: string | null = path.join(base, 'web')) {
  const services = createStartupGate<OrdRequestOptions>('The library', 60_000);
  let background = '#15151c';
  let text = '#93939d';
  const handle = createEarlyProtocolHandler({
    webDist,
    background: () => background,
    text: () => text,
    services,
  });
  const get = (url: string) => handle(new Request(url));
  return {
    services,
    get,
    setBackground: (color: string, quiet = text) => {
      background = color;
      text = quiet;
    },
    open: () => services.open({ roots }),
  };
}

describe('createEarlyProtocolHandler', () => {
  it('serves the page’s own files before the services exist', async () => {
    const { get, services } = setup();
    const page = await get('ord://app/index.html');
    expect(page.status).toBe(200);
    expect(await page.text()).toBe('<p>page</p>');
    expect(await (await get('ord://app/')).text()).toBe('<p>page</p>');
    expect(await (await get('ord://app/assets/main.js')).text()).toBe('main');
    expect(services.current()).toBeUndefined();
  });

  it('answers the colour file with the window’s colour, as it is at the time of the request', async () => {
    const { get, setBackground } = setup();
    const first = await get(`ord://app${BOOT_THEME_PATH}`);
    expect(first.headers.get('content-type')).toBe('text/css');
    expect(first.headers.get('cache-control')).toBe('no-cache');
    expect(await first.text()).toBe(':root{--boot-bg:#15151c;--boot-fg:#93939d}\n');
    setBackground('#0d1016');
    expect(await (await get(`ord://app${BOOT_THEME_PATH}`)).text()).toBe(
      ':root{--boot-bg:#0d1016;--boot-fg:#93939d}\n',
    );
    // A light interface: a light ground and dark text, from the first frame.
    setBackground('#efeff1', '#5a5a63');
    expect(await (await get(`ord://app${BOOT_THEME_PATH}`)).text()).toBe(
      ':root{--boot-bg:#efeff1;--boot-fg:#5a5a63}\n',
    );
  });

  it('holds the library’s files until the services are ready, then serves them', async () => {
    const { get, open } = setup();
    let answered = false;
    const request = get('ord://imported/songs/set/Audio.mp3').then((response) => {
      answered = true;
      return response;
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(answered).toBe(false);
    open();
    const response = await request;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('song');
  });

  it('serves the files it is given instead of the services’ while it is given any', async () => {
    let instead: OrdRequestOptions | undefined;
    const services = createStartupGate<OrdRequestOptions>('The library', 60_000);
    services.open({ roots });
    const handle = createEarlyProtocolHandler({
      webDist: path.join(base, 'web'),
      background: () => '#000000',
      text: () => '#ffffff',
      services,
      instead: () => instead,
    });
    const song = () => handle(new Request('ord://imported/songs/set/Audio.mp3'));
    expect((await song()).status).toBe(200);
    instead = { roots: { ...roots, songs: path.join(base, 'elsewhere') } };
    expect((await song()).status).toBe(404);
    instead = undefined;
    expect(await (await song()).text()).toBe('song');
  });

  it('refuses the library’s files when the services do not come in time', async () => {
    const { get } = setup();
    const request = get('ord://imported/songs/set/Audio.mp3');
    await vi.advanceTimersByTimeAsync(60_000);
    const response = await request;
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('The application is still starting.');
  });

  it('serves the library’s files at once when the services are ready', async () => {
    const { get, open } = setup();
    open();
    expect(await (await get('ord://imported/songs/set/Audio.mp3')).text()).toBe('song');
    expect(await (await get('ord://app/index.html')).text()).toBe('<p>page</p>');
  });

  it('serves no page when a development server serves it', async () => {
    const { get } = setup(null);
    expect((await get('ord://app/index.html')).status).toBe(404);
  });

  it('never lets an early request read outside the page’s folder', async () => {
    const { get } = setup();
    expect((await get('ord://app/..%2Flibrary/songs/set/Audio.mp3')).status).toBe(403);
    expect((await get('ord://app/../library/songs/set/Audio.mp3')).status).not.toBe(200);
    // The page-only roots hold no folder of the library: nothing else is served before the services.
    const early = get('ord://imported/songs/set/Audio.mp3');
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await early).status).toBe(503);
  });
});
