/**
 * What each IPC channel does. The handlers only receive requests the
 * dispatcher has already validated; everything they need from Electron or the
 * library comes in through {@link HandlerContext}, so they can be tested
 * without either.
 */
import type { AppInfo, ImportResult, IpcEventName, IpcEvents, LibraryKind } from '@ord/core';
import { OrdError } from '@ord/server';
import type { LibraryService } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';

/** Sends an event to the app's page (if it is open); never throws. */
export type EmitEvent = <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => void;

/** The parts of Electron's open dialog the handlers use. */
export interface OpenDialogOptions {
  title: string;
  properties: Array<'openFile' | 'multiSelections'>;
  filters: Array<{ name: string; extensions: string[] }>;
}

export interface HandlerContext {
  library: LibraryService;
  /** Answered by `app.info`. */
  appInfo: AppInfo;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string[]>;
  /** Shows a folder picker; resolves to the chosen folder, null when cancelled. */
  pickFolder(title: string): Promise<string | null>;
  emit: EmitEvent;
}

export const IMPORT_DIALOG_OPTIONS: OpenDialogOptions = {
  title: 'Import beatmaps, skins and replays',
  properties: ['openFile', 'multiSelections'],
  filters: [
    { name: 'osu! beatmaps, skins and replays', extensions: ['osz', 'osk', 'osr'] },
    { name: 'All files', extensions: ['*'] },
  ],
};

/** The kinds of library lists that the successful imports among `results` changed, in a fixed order. */
export function changedKinds(results: readonly ImportResult[]): LibraryKind[] {
  const kinds: LibraryKind[] = [];
  if (results.some((result) => result.ok && result.type === 'beatmapset')) kinds.push('songs');
  if (results.some((result) => result.ok && result.type === 'skin')) kinds.push('skins');
  if (results.some((result) => result.ok && result.type === 'replay')) kinds.push('replays');
  return kinds;
}

/**
 * The answer of a channel whose contract is fixed but whose work is not written yet: an
 * `INTERNAL` error the page reports like any other failure.
 */
async function notImplemented(): Promise<never> {
  throw new OrdError('INTERNAL', 'Not implemented yet.');
}

export function createHandlers(context: HandlerContext): IpcHandlers {
  const { library } = context;
  return {
    'app.info': async () => ({ ...context.appInfo }),
    'library.listBeatmapSets': () => library.listBeatmapSets(),
    'library.listSkins': () => library.listSkins(),
    'library.beatmapSetManifest': ({ id }) => library.beatmapSetManifest(id),
    'library.skinManifest': ({ id }) => library.skinManifest(id),
    'library.listReplays': ({ beatmapMd5 }) => library.listReplays(beatmapMd5),
    'library.import': async ({ paths }) => {
      const results = await library.importPaths(paths);
      const kinds = changedKinds(results);
      // Sent once the library already holds the new items, so a page that
      // refreshes on the event lists them.
      if (kinds.length > 0) context.emit('library.changed', { kinds });
      return results;
    },
    'dialog.openImportFiles': () => context.showOpenDialog(IMPORT_DIALOG_OPTIONS),
    'sources.status': () => library.sources(),
    'sources.configure': (request) => library.configureSource(request),
    'sources.rescan': ({ sources }) => library.rescan(sources),
    'sources.check': () => library.checkSources(),
    'dialog.pickFolder': ({ title }) => context.pickFolder(title),
    'library.delete': notImplemented,
    'shell.showItem': notImplemented,
    'shell.openLibraryFolder': notImplemented,
    'library.location': notImplemented,
    'library.checkMove': notImplemented,
    'library.move': notImplemented,
    'library.resetLocation': notImplemented,
    'pp.difficulty': notImplemented,
    'pp.play': notImplemented,
  };
}
