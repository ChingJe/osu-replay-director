/**
 * The `projects.*` channels: the project service answers them; the main process adds the open
 * and save dialogs. A project is deleted into the system's trash. The page never sees a path: a
 * file to import is named by a random token the main process gave for it, for a file the user
 * picked in the open dialog or dropped on the page (whose path the preload gave the page, as
 * for any dropped file; only absolute paths on this computer are taken). A project is exported
 * under its own name, made safe for a file name.
 */
import { PROJECT_FILE_EXTENSION } from '@ord/core';
import type { IpcEventName, IpcEvents, LibraryKind, ProjectChannels } from '@ord/core';
import type { ProjectService, TrashItem } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import type { OpenDialogOptions } from './handlers.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import { createOfferedPaths } from '../validate/offered-paths.ts';
import { offeredFileName, withExtension } from '../files/save-files.ts';
import type { SaveDialogOptions } from '../files/save-files.ts';

export interface ProjectHandlerContext {
  projects: Pick<
    ProjectService,
    | 'list'
    | 'get'
    | 'setAside'
    | 'save'
    | 'rename'
    | 'duplicate'
    | 'delete'
    | 'exportFile'
    | 'exportPlan'
    | 'previewImport'
    | 'import'
  >;
  trashItem: TrashItem;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions, purpose: DialogPurpose): Promise<string | null>;
  /** Tells the page that lists changed (`library.changed` after an import added to the library). */
  emit<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void;
}

const PROJECT_FILTER = { name: 'Projects', extensions: [PROJECT_FILE_EXTENSION.slice(1)] };

export const PROJECT_OPEN_DIALOG: OpenDialogOptions = {
  title: 'Import a project',
  properties: ['openFile'],
  filters: [PROJECT_FILTER, { name: 'All files', extensions: ['*'] }],
};

/** The file name a project called `name` is offered under. */
export function projectFileName(name: string): string {
  return offeredFileName(name, PROJECT_FILE_EXTENSION, 'project');
}

/** Most files offered for import whose tokens are kept; older tokens are forgotten. */
const MAX_OFFERED_FILES = 32;

export function createProjectHandlers(
  context: ProjectHandlerContext,
): Pick<IpcHandlers, keyof ProjectChannels> {
  const { projects } = context;
  const offered = createOfferedPaths(
    MAX_OFFERED_FILES,
    'That project file is no longer at hand; choose it again.',
  );
  return {
    'projects.list': () => projects.list(),
    'projects.get': ({ id, peek }) => projects.get(id, peek === true),
    'projects.setAside': async ({ id }) => ({ fileName: await projects.setAside(id) }),
    'projects.save': async ({ id, meta, project, create, keepTime }) => {
      await projects.save(id, meta, project, create, keepTime === true);
      return null;
    },
    'projects.rename': ({ id, name }) => projects.rename(id, name),
    'projects.duplicate': ({ id, name }) => projects.duplicate(id, name),
    'projects.delete': async ({ id }) => {
      await projects.delete(id, context.trashItem);
      return null;
    },
    'projects.exportPlan': ({ id }) => projects.exportPlan(id),
    'projects.exportFile': async ({ id, pack }) => {
      // Offered under the version's name; a play with several versions has a file for each.
      const name = (await projects.list()).find((entry) => entry.id === id)?.meta?.name ?? '';
      const chosen = await context.showSaveDialog(
        {
          title: 'Export a project',
          defaultPath: projectFileName(name),
          // Only the project filter, so that the dialog itself adds the extension (where the
          // system's dialog does) and asks before replacing a file of that name.
          filters: [PROJECT_FILTER],
          properties: ['showOverwriteConfirmation'],
        },
        'export-project',
      );
      if (chosen === null) return null;
      const file = await withExtension(chosen, PROJECT_FILE_EXTENSION);
      return projects.exportFile(id, pack, file);
    },
    'projects.pickFile': async () => {
      const [file] = await context.showOpenDialog(PROJECT_OPEN_DIALOG, 'import-project');
      return file === undefined ? null : offered.offer(file);
    },
    'projects.dropFile': async ({ path: file }) => offered.offer(file),
    'projects.previewImport': async ({ token }) => projects.previewImport(offered.path(token)),
    'projects.import': async ({ token, sha256 }) => {
      const result = await projects.import(offered.path(token), sha256);
      // Sent once the library already holds what the file brought, so a page that refreshes on
      // the event lists it.
      const kinds: LibraryKind[] = result.changed;
      if (kinds.length > 0) context.emit('library.changed', { kinds });
      return result;
    },
  };
}
