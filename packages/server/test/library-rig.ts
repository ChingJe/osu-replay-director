import { mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { vi } from 'vitest';
import type { IpcEventName } from '@ord/core';
import { mediaWorkers } from '../../../test-support/media-workers.ts';
import { createAppServices } from '../src/app-services.ts';
import type { AppServices, AppServicesOptions } from '../src/app-services.ts';
import { importBytes, makeZip, noKeychain, openTestLibrary, sampleOsuFile } from './helpers.ts';

export const oneSet = makeZip([{ name: 'a.osu', data: sampleOsuFile() }]);

export const namesIn = async (folder: string) =>
  (await readdir(folder, { recursive: true })).sort();

/** Folders of `root` for the application's services: `mine` is the library the settings name. */
export class LibraryRig {
  readonly root: string;
  readonly home: string;
  readonly defaultDir: string;
  chosen: string;
  readonly events: [IpcEventName, unknown][] = [];

  constructor(root: string) {
    this.root = root;
    this.home = path.join(root, 'home');
    this.defaultDir = path.join(root, 'library');
    this.chosen = path.join(root, 'mine');
    vi.stubEnv('HOME', this.home);
    vi.stubEnv('USERPROFILE', this.home);
    vi.stubEnv('LOCALAPPDATA', undefined);
    vi.stubEnv('APPDATA', undefined);
    vi.stubEnv('XDG_DATA_HOME', undefined);
  }

  settingsFile(name: string): string {
    return path.join(this.root, 'settings', name);
  }

  async writeSettings(name: string, content: object): Promise<void> {
    await mkdir(path.join(this.root, 'settings'), { recursive: true });
    await writeFile(this.settingsFile(name), JSON.stringify({ version: 1, ...content }));
  }

  choose(more: object = {}): Promise<void> {
    return this.writeSettings('app-settings.json', { libraryDir: this.chosen, ...more });
  }

  async makeLibrary(folder = this.chosen): Promise<void> {
    await importBytes((await openTestLibrary(folder)).library, this.root, 'mine.osz', oneSet);
  }

  /** Puts a link to `target` in the place of a folder of `library`. */
  async link(name: string, target: string, library = this.chosen): Promise<string> {
    const place = path.join(library, name);
    await rm(place, { recursive: true, force: true });
    await symlink(target, place, 'junction');
    return place;
  }

  start(more: Partial<AppServicesOptions> = {}): Promise<AppServices> {
    return createAppServices({
      dataDir: this.defaultDir,
      cacheDir: path.join(this.root, 'cache'),
      settingsDir: path.join(this.root, 'settings'),
      helperExecutable: null,
      builtinSkins: path.join(this.root, 'builtin'),
      pathOverrides: false,
      appVersion: '0.0.0-test',
      ...mediaWorkers(),
      encryption: noKeychain,
      defaultVideoFolder: path.join(this.root, 'Videos'),
      fetch: async () => {
        throw new Error('No network in tests.');
      },
      emit: (event, payload) => this.events.push([event, payload]),
      log: { info: () => {}, note: () => {}, warn: () => {}, error: () => {} },
      ...more,
    });
  }
}
