// The practice: services of their own on a new folder filled with the sample data, which the main
// window uses instead of the user's until it leaves. The user's services keep running meanwhile.
import { lstat, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { IpcEventName, IpcEvents, SettingsObject } from '@ord/core';
import { OrdError, filesystemFailure, fillPracticeLibrary } from '@ord/server';
import type { AppServices, DetectHost, Encryption } from '@ord/server';
import type { OrdRequestOptions } from '../app/protocol.ts';
import type { CallerWindow } from '../windows/window-access.ts';
import type { Dispatch } from '../ipc/dispatcher.ts';
import type { BuiltServices, ServicesEnvironment } from './build-services.ts';

// The settings that make the practice look, sound and answer the keys as the user's screens do.
const CARRIED = {
  portable: ['appearance', 'shortcuts', 'keymap'],
  machine: ['volume'],
} as const;

// Only a folder named so and holding this mark is one a practice made.
const RUN = /^run-[A-Za-z0-9]{6}$/;
const MARK = '.ord-practice';

const isFolder = (at: string): Promise<boolean> =>
  lstat(at).then(
    (stats) => stats.isDirectory(),
    () => false,
  );

type Emit = <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => void;

export interface PracticeFolders {
  dataDir: string;
  cacheDir: string;
  settingsDir: string;
}

export interface PracticeOptions {
  /** Where the practices' folders are made; what is in it when the application starts is left over. */
  root: string;
  samples: string;
  build(
    folders: PracticeFolders,
    user: AppServices,
    emit: Emit,
    onServices: (started: AppServices) => void,
  ): Promise<BuiltServices>;
  close(started: AppServices): Promise<void>;
  send: Emit;
  log: { note(message: string): void; warn(message: string, error?: unknown): void };
}

interface Running {
  built: BuiltServices;
  folder: string;
  live: { on: boolean };
  /** The main process's resident memory before the practice started, bytes. */
  rssBefore: number;
}

export interface PracticeControls {
  practising(): boolean;
  /** While practising, a new practice takes the place of the one that runs, which goes on when it cannot. */
  start(): Promise<void>;
  leave(): Promise<void>;
}

function carried(stored: SettingsObject | null, keys: readonly string[]): SettingsObject {
  const kept: SettingsObject = {};
  for (const key of keys) if (stored?.[key] !== undefined) kept[key] = stored[key];
  return kept;
}

function startFailure(error: unknown): OrdError {
  const done = 'the practice could not be started';
  if (error instanceof OrdError) return error;
  return (
    filesystemFailure(error, done, 'write') ??
    new OrdError('INTERNAL', 'The practice could not be started.', error)
  );
}

const NO_KEYCHAIN: Encryption = {
  keychain: async () => ({ available: false, name: 'none' }),
  encrypt: () =>
    Promise.reject(new OrdError('KEYCHAIN_UNAVAILABLE', 'Nothing is kept while practising.')),
  decrypt: () =>
    Promise.reject(new OrdError('KEYCHAIN_UNAVAILABLE', 'Nothing is kept while practising.')),
};

const offline: ServicesEnvironment['fetch'] = () =>
  Promise.reject(new OrdError('API_UNREACHABLE', 'The practice makes no connections.'));

const noInstallsHost = (homedir: string): DetectHost => ({
  platform: process.platform,
  env: {},
  homedir,
  kind: async () => null,
  readText: async () => null,
  queryRegistry: async () => null,
});

/**
 * The environment of a practice's services: `env`, the user's, on `folders`, with no connection, no
 * osu! folder, no keychain, no render window, and deletes that never reach the system's trash. The
 * helper is the user's, started for the practice alone, and only reads the practice's files.
 */
export function practiceEnvironment(
  env: ServicesEnvironment,
  folders: PracticeFolders,
  user: AppServices,
  emit: Emit,
  showBackground: (color: string) => void,
  onServices: (started: AppServices) => void,
): ServicesEnvironment {
  const { askLinks: _askLinks, ...rest } = env;
  return {
    ...rest,
    ...folders,
    user,
    commandLine: false,
    hold: false,
    fixedFolders: true,
    detectHost: noInstallsHost(folders.dataDir),
    encryption: NO_KEYCHAIN,
    fetch: offline,
    updateFetch: null,
    emit,
    trashItem: (item) => rm(item, { recursive: true, force: true }),
    setBackground: async (color) => showBackground(color),
    renderWindow: null,
    onServices,
    onRenderWindows: () => {},
  };
}

const megabytes = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);

export class Practice implements PracticeControls {
  readonly #options: PracticeOptions;
  #user: BuiltServices | null = null;
  #running: Running | null = null;
  #turn: Promise<unknown> = Promise.resolve();

  constructor(options: PracticeOptions) {
    this.#options = options;
  }

  setUser(user: BuiltServices): void {
    this.#user = user;
  }

  practising(): boolean {
    return this.#running !== null;
  }

  /** The dispatcher for a call from `from` while practising; null for the user's. */
  dispatchFor(from: CallerWindow | null): Dispatch | null {
    return from === 'main' ? (this.#running?.built.dispatch ?? null) : null;
  }

  files(): OrdRequestOptions | undefined {
    return this.#running?.built.files;
  }

  start(): Promise<void> {
    return this.#inTurn(() => this.#start());
  }

  leave(): Promise<void> {
    return this.#inTurn(() => this.#leave());
  }

  /** Removes the folders of practices a crash or a kill left behind; never rejects. */
  removeLeftovers(): Promise<void> {
    return this.#inTurn(() => this.#removeLeftovers());
  }

  async #removeLeftovers(): Promise<void> {
    const root = this.#options.root;
    if (!(await isFolder(root))) return;
    const names = await readdir(root).catch(() => []);
    for (const name of names) {
      const run = path.join(root, name);
      if (!RUN.test(name) || !(await isFolder(run))) continue;
      const marked = await lstat(path.join(run, MARK)).then(
        (stats) => stats.isFile(),
        () => false,
      );
      if (!marked) continue;
      await rm(run, { recursive: true, force: true }).catch((error: unknown) =>
        this.#options.log.warn('A practice folder was left behind.', error),
      );
    }
  }

  #inTurn(work: () => Promise<void>): Promise<void> {
    const next = this.#turn.then(work, work);
    this.#turn = next.catch(() => {});
    return next;
  }

  async #start(): Promise<void> {
    const before = this.#running;
    const user = this.#user;
    if (user === null) throw new OrdError('INTERNAL', 'The application is still starting.');
    const began = performance.now();
    const rssBefore = before?.rssBefore ?? process.memoryUsage().rss;
    let folder: string | null = null;
    const made: { started: AppServices | null } = { started: null };
    try {
      await mkdir(this.#options.root, { recursive: true });
      if (!(await isFolder(this.#options.root))) {
        throw new OrdError('UNSAFE_PATH', 'The practice folder is a link or a file.');
      }
      folder = await mkdtemp(path.join(this.#options.root, 'run-'));
      await writeFile(path.join(folder, MARK), '');
      const stored = await user.started.settings.read(true);
      const live = { on: false };
      const emit: Emit = (event, payload) => {
        if (live.on) this.#options.send(event, payload);
      };
      const built = await this.#options.build(
        {
          dataDir: path.join(folder, 'library'),
          cacheDir: path.join(folder, 'cache'),
          settingsDir: path.join(folder, 'settings'),
        },
        user.started,
        emit,
        (started) => {
          made.started = started;
        },
      );
      made.started = built.started;
      for (const kind of ['portable', 'machine'] as const) {
        const kept = carried(stored[kind], CARRIED[kind]);
        if (Object.keys(kept).length > 0) await built.started.settings.write(kind, kept);
      }
      const scratch = path.join(folder, 'scratch');
      await mkdir(scratch);
      await fillPracticeLibrary(this.#options.samples, {
        library: built.started.library,
        apiCache: built.started.apiCache,
        assets: built.started.assets,
        picturesFolder: built.started.roots.pictures,
        scratch,
      });
      await rm(scratch, { recursive: true, force: true });
      live.on = true;
      this.#running = { built, folder, live, rssBefore };
    } catch (error) {
      if (made.started !== null) {
        await this.#options
          .close(made.started)
          .catch((closing: unknown) =>
            this.#options.log.warn('The practice services could not be closed.', closing),
          );
      }
      if (folder !== null) await rm(folder, { recursive: true, force: true }).catch(() => {});
      throw startFailure(error);
    }
    if (before !== null) await this.#end(before);
    const ms = Math.round(performance.now() - began);
    const more = megabytes(process.memoryUsage().rss - rssBefore);
    this.#options.log.note(`Practice started in ${ms} ms (main process: ${more} MB more).`);
  }

  async #end({ built, folder, live }: Running): Promise<void> {
    live.on = false;
    await this.#options
      .close(built.started)
      .catch((error: unknown) =>
        this.#options.log.warn('The practice services could not be closed.', error),
      );
    await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch((error: unknown) =>
      this.#options.log.warn('The practice folder could not be removed.', error),
    );
  }

  async #leave(): Promise<void> {
    const running = this.#running;
    if (running === null) return;
    const began = performance.now();
    this.#running = null;
    await this.#end(running);
    const ms = Math.round(performance.now() - began);
    const more = megabytes(process.memoryUsage().rss - running.rssBefore);
    this.#options.log.note(
      `Practice left in ${ms} ms (main process: ${more} MB more than before).`,
    );
  }
}
