import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ExportQueueState } from '@ord/core';
import type { AppServices } from '@ord/server';
import { createAppLog } from '../src/app/app-log.ts';
import { buildServices } from '../src/handlers/build-services.ts';
import type { ServicesEnvironment } from '../src/handlers/build-services.ts';

vi.mock('electron', () => ({ BrowserWindow: class {} }));

let root: string;
let opened: AppServices[];

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'ord-build-services-'));
  opened = [];
});

afterEach(async () => {
  for (const services of opened) await services.close();
  await rm(root, { recursive: true, force: true });
});

function environment(user?: ServicesEnvironment['user']): ServicesEnvironment {
  const given: Partial<ServicesEnvironment> = {
    packaged: true,
    dataDir: path.join(root, 'library'),
    cacheDir: path.join(root, 'cache'),
    settingsDir: path.join(root, 'settings'),
    fixedFolders: true,
    helperExecutable: null,
    builtinSkins: path.join(root, 'skins'),
    builtinStyles: path.join(root, 'styles'),
    webDist: null,
    workerFolder: root,
    appVersion: '0.0.0-test',
    updateFetch: null,
    emit: () => {},
    defaultVideoFolder: path.join(root, 'videos'),
    dialogs: { open: async () => [], save: async () => null },
    log: createAppLog(path.join(root, 'logs'), { log: () => {}, warn: () => {}, error: () => {} }),
    renderWindow: null,
    onServices: (services) => opened.push(services),
    ...(user === undefined ? {} : { user }),
  };
  return given as ServicesEnvironment;
}

test('what closing the window would end is the user’s, also from the services of a practice', async () => {
  const own = await buildServices(environment());
  expect(await own.dispatch('window.runningWork', {})).toEqual({
    ok: true,
    value: { exports: { items: [], paused: false }, imports: 0 },
  });

  const exports: ExportQueueState = { items: [], paused: true };
  const user = {
    local: own.started.local,
    exports: { state: () => exports },
    imports: { running: 2 },
  } as unknown as AppServices;
  const practice = await buildServices(environment(user));
  expect(await practice.dispatch('window.runningWork', {})).toEqual({
    ok: true,
    value: { exports, imports: 2 },
  });
});
