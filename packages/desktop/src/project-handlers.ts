/**
 * The `projects.*` channels: the project service answers them. A project is deleted into the
 * system's trash.
 */
import type { ProjectChannels } from '@ord/core';
import type { ProjectService, TrashItem } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';

export interface ProjectHandlerContext {
  projects: Pick<ProjectService, 'list' | 'get' | 'save' | 'delete'>;
  trashItem: TrashItem;
}

export function createProjectHandlers(
  context: ProjectHandlerContext,
): Pick<IpcHandlers, keyof ProjectChannels> {
  const { projects } = context;
  return {
    'projects.list': () => projects.list(),
    'projects.get': ({ key }) => projects.get(key),
    'projects.save': async ({ key, meta, project }) => {
      await projects.save(key, meta, project);
      return null;
    },
    'projects.delete': async ({ id }) => {
      await projects.delete(id, context.trashItem);
      return null;
    },
  };
}
