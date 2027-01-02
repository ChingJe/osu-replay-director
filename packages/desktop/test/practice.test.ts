import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createAppServices } from '@ord/server';
import type { AppServices } from '@ord/server';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { useGeneratedSamples } from '../../../test-support/practice-samples.ts';
import type { BuiltServices, ServicesEnvironment } from '../src/handlers/build-services.ts';
import { Practice, practiceEnvironment } from '../src/handlers/practice.ts';
import type { PracticeFolders, PracticeOptions } from '../src/handlers/practice.ts';

const samples = useGeneratedSamples();
let root: string;
let opened: AppServices[];
const close = vi.fn((started: AppServices) => started.close());

const quiet = { info: () => {}, note: () => {}, warn: () => {}, error: () => {} };
const offline = async (): Promise<Response> => {
  throw new Error('No network in tests.');
};
const noKeychain = {
  keychain: async () => ({ available: false, name: 'none' }),
  encrypt: () => Promise.reject(new Error('none')),
  decrypt: () => Promise.reject(new Error('none')),
};

async function services(folders: PracticeFolders): Promise<BuiltServices> {
  const builtinSkins = path.join(root, 'builtin');
  await mkdir(path.join(builtinSkins, 'clean'), { recursive: true });
  await writeFile(path.join(builtinSkins, 'clean', 'skin.ini'), '[General]\nName: Clean\n');
  const started = await createAppServices({
    ...folders,
    dataDirFixed: true,
    cacheDirFixed: true,
    helperExecutable: null,
    builtinSkins,
    pathOverrides: false,
    appVersion: '0.0.0-test',
    ...mediaWorkers(),
    encryption: noKeychain,
    defaultVideoFolder: path.join(root, 'Videos'),
    fetch: offline,
    updateFetch: null,
    emit: () => {},
    log: quiet,
  });
  opened.push(started);
  return {
    started,
    dispatch: async () => ({ ok: true, value: folders.dataDir }),
    files: { roots: started.roots },
  };
}

function userServices(): Promise<BuiltServices> {
  return services({
    dataDir: path.join(root, 'user', 'library'),
    cacheDir: path.join(root, 'user', 'cache'),
    settingsDir: path.join(root, 'user', 'settings'),
  });
}

function practice(more: { samples?: string; build?: PracticeOptions['build'] } = {}): Practice {
  return new Practice({
    root: path.join(root, 'practices'),
    samples: more.samples ?? samples(),
    build: more.build ?? ((folders) => services(folders)),
    close,
    send: () => {},
    log: { note: () => {}, warn: () => {} },
  });
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'ord-practice-'));
  opened = [];
  close.mockClear();
});

afterEach(async () => {
  await Promise.all(opened.map((started) => started.close()));
  await rm(root, { recursive: true, force: true });
});

describe('Practice', () => {
  test('serves the main window from its own folder until it leaves', async () => {
    const user = await userServices();
    await user.started.settings.write('portable', {
      appearance: { theme: 'sample' },
      shortcuts: { library: {} },
      skinId: 'builtin:clean',
    });
    await user.started.settings.write('machine', { volume: { master: 0.25 }, studio: {} });
    const given: AppServices[] = [];
    const switched = practice({
      build: (folders, theirs) => {
        given.push(theirs);
        return services(folders);
      },
    });
    switched.setUser(user);
    expect(switched.dispatchFor('main')).toBeNull();

    await switched.start();
    expect(switched.practising()).toBe(true);
    expect(switched.dispatchFor('render')).toBeNull();
    expect(given).toHaveLength(1);
    expect(given[0]).toBe(user.started);
    const answer = await switched.dispatchFor('main')!('app.info', {});
    const dataDir = (answer as { value: string }).value;
    expect(dataDir.startsWith(path.join(root, 'practices'))).toBe(true);
    await expect(readFile(path.join(path.dirname(dataDir), '.ord-practice'), 'utf8')).resolves.toBe(
      '',
    );
    const running = opened.at(-1)!;
    expect((await running.library.listBeatmapSets()).length).toBe(2);
    const practising = await running.settings.read();
    expect(practising.portable).toEqual({
      appearance: { theme: 'sample' },
      shortcuts: { library: {} },
    });
    expect(practising.machine).toEqual({ volume: { master: 0.25 } });

    expect(close).not.toHaveBeenCalled();
    await switched.leave();
    expect(close).toHaveBeenCalledExactlyOnceWith(running);
    expect(switched.practising()).toBe(false);
    expect(switched.dispatchFor('main')).toBeNull();
    expect(switched.files()).toBeUndefined();
    expect(await readdir(path.join(root, 'practices'))).toEqual([]);
  });

  test('started again is a new practice, and the one before is gone', async () => {
    const switched = practice();
    switched.setUser(await userServices());
    await switched.start();
    const first = opened.at(-1)!;
    const [folder] = await readdir(path.join(root, 'practices'));
    await writeFile(path.join(root, 'practices', folder!, 'library', 'left.txt'), 'x');
    await switched.start();
    expect(close).toHaveBeenCalledExactlyOnceWith(first);
    const now = await readdir(path.join(root, 'practices'));
    expect(now).toHaveLength(1);
    expect(now).not.toEqual([folder]);
    const answer = await switched.dispatchFor('main')!('app.info', {});
    expect((answer as { value: string }).value).toContain(now[0]!);
  });

  test('one that cannot be started again goes on as it was', async () => {
    let refuse = false;
    const switched = practice({
      build: (folders) =>
        refuse ? Promise.reject(new Error('The disk is full.')) : services(folders),
    });
    switched.setUser(await userServices());
    await switched.start();
    const [folder] = await readdir(path.join(root, 'practices'));
    refuse = true;
    await expect(switched.start()).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(close).not.toHaveBeenCalled();
    expect(switched.practising()).toBe(true);
    expect(await readdir(path.join(root, 'practices'))).toEqual([folder]);
  });

  test('leaves for the user’s services even when its own cannot be closed', async () => {
    const switched = practice();
    switched.setUser(await userServices());
    await switched.start();
    close.mockRejectedValueOnce(new Error('The helper does not end.'));
    await switched.leave();
    expect(switched.practising()).toBe(false);
    expect(await readdir(path.join(root, 'practices'))).toEqual([]);
  });

  test('a practice that cannot be made leaves nothing behind and says why', async () => {
    const switched = practice({ samples: path.join(root, 'no-samples') });
    switched.setUser(await userServices());
    await expect(switched.start()).rejects.toMatchObject({ code: expect.any(String) });
    expect(close).toHaveBeenCalledExactlyOnceWith(opened.at(-1));
    expect(switched.practising()).toBe(false);
    expect(await readdir(path.join(root, 'practices'))).toEqual([]);
  });

  test('services that started before the build failed are closed', async () => {
    const switched = practice({
      build: async (folders, _user, _emit, onServices) => {
        onServices((await services(folders)).started);
        throw new Error('The render window could not be made.');
      },
    });
    switched.setUser(await userServices());
    await expect(switched.start()).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(close).toHaveBeenCalledExactlyOnceWith(opened.at(-1));
    expect(await readdir(path.join(root, 'practices'))).toEqual([]);
  });

  test('the folders a killed practice left are removed', async () => {
    const left = path.join(root, 'practices', 'run-Ab12Cd');
    await mkdir(path.join(left, 'library', 'songs'), { recursive: true });
    await writeFile(path.join(left, 'library', 'songs', 'a.osu'), 'x');
    await writeFile(path.join(left, '.ord-practice'), '');
    await practice().removeLeftovers();
    expect(await readdir(path.join(root, 'practices'))).toEqual([]);
  });

  test('what a practice did not make is left where the practices go', async () => {
    const at = path.join(root, 'practices');
    await mkdir(path.join(at, 'my songs'), { recursive: true });
    await writeFile(path.join(at, 'my songs', 'take.wav'), 'mine');
    await writeFile(path.join(at, 'notes.txt'), 'mine');
    await mkdir(path.join(at, 'run-Ef34Gh', 'library'), { recursive: true });
    await practice().removeLeftovers();
    expect((await readdir(at)).sort()).toEqual(['my songs', 'notes.txt', 'run-Ef34Gh']);
  });

  test('a link where the practices go is neither emptied nor used', async () => {
    const mine = path.join(root, 'Documents');
    await mkdir(path.join(mine, 'run-Ab12Cd'), { recursive: true });
    await writeFile(path.join(mine, 'run-Ab12Cd', '.ord-practice'), '');
    await writeFile(path.join(mine, 'thesis.txt'), 'mine');
    await symlink(mine, path.join(root, 'practices'));
    const linked = practice();
    await linked.removeLeftovers();
    linked.setUser(await userServices());
    await expect(linked.start()).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
    expect((await readdir(mine)).sort()).toEqual(['run-Ab12Cd', 'thesis.txt']);
    expect(await readFile(path.join(mine, 'thesis.txt'), 'utf8')).toBe('mine');
  });

  test('a link among the practices is not followed', async () => {
    const mine = path.join(root, 'Documents');
    await mkdir(mine, { recursive: true });
    await writeFile(path.join(mine, '.ord-practice'), '');
    await writeFile(path.join(mine, 'thesis.txt'), 'mine');
    const made = path.join(root, 'practices', 'run-Ab12Cd');
    await mkdir(made, { recursive: true });
    await writeFile(path.join(made, '.ord-practice'), '');
    await symlink(mine, path.join(made, 'link'));
    await symlink(mine, path.join(root, 'practices', 'run-Zz99Zz'));
    await practice().removeLeftovers();
    expect(await readdir(path.join(root, 'practices'))).toEqual(['run-Zz99Zz']);
    expect((await readdir(mine)).sort()).toEqual(['.ord-practice', 'thesis.txt']);
  });
});

test('the services of a practice connect nowhere, read no osu! folder and have the helper', async () => {
  const user = {
    fetch: vi.fn(offline),
    updateFetch: vi.fn(offline),
    askLinks: vi.fn(),
    trashItem: vi.fn(),
    helperExecutable: '/helper',
    setBackground: vi.fn(async () => {}),
    renderWindow: { preload: 'p', pageUrl: 'u', background: false },
    dataDir: '/user/library',
  } as unknown as ServicesEnvironment;
  const folders = {
    dataDir: path.join(root, 'p', 'library'),
    cacheDir: path.join(root, 'p', 'cache'),
    settingsDir: path.join(root, 'p', 'settings'),
  };
  const shown: string[] = [];
  const onServices = vi.fn();
  const started = {} as AppServices;
  const env = practiceEnvironment(
    user,
    folders,
    started,
    () => {},
    (color) => shown.push(color),
    onServices,
  );
  expect(env.onServices).toBe(onServices);
  expect(env.user).toBe(started);
  expect(env).toMatchObject({ ...folders, fixedFolders: true, renderWindow: null });
  expect(env.updateFetch).toBeNull();
  expect('askLinks' in env).toBe(false);
  expect(env.helperExecutable).toBe('/helper');
  await expect(
    env.fetch('https://osu.ppy.sh/', {
      method: 'GET',
      headers: {},
      signal: new AbortController().signal,
    }),
  ).rejects.toMatchObject({
    code: 'API_UNREACHABLE',
  });
  expect(user.fetch).not.toHaveBeenCalled();
  expect(await env.detectHost!.kind(path.join(root))).toBeNull();
  expect(await env.detectHost!.readText('/etc/hostname')).toBeNull();
  expect(env.detectHost!.env).toEqual({});
  expect((await env.encryption.keychain()).available).toBe(false);
  await env.setBackground('#123456');
  expect(shown).toEqual(['#123456']);
  expect(user.setBackground).not.toHaveBeenCalled();
  const deleted = path.join(root, 'deleted');
  await mkdir(deleted);
  await env.trashItem(deleted);
  expect(user.trashItem).not.toHaveBeenCalled();
  await expect(readdir(deleted)).rejects.toMatchObject({ code: 'ENOENT' });
});
