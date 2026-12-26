/** A page whose main process keeps projects as real files: `window.ord` over a `ProjectStore`. */

import path from 'node:path';
import { OrdError } from '../packages/server/src/errors.ts';
import { ProjectStore } from '../packages/server/src/projects/store.ts';
import type { ApiErrorCode, IpcRequest, IpcResponse, OrdBridge, ProjectChannels } from '@ord/core';

type Answers = {
  [C in keyof ProjectChannels]?: (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
};

/** The bridge to the projects in `folder`; `before` runs before each call and may refuse it with a code. */
export function projectFolder(
  folder: string,
  before: (channel: string) => Promise<ApiErrorCode | null>,
): { readonly ord: OrdBridge; fileOf(id: string): string } {
  const store = new ProjectStore(
    () => folder,
    () => {},
  );
  const answers: Answers = {
    'projects.list': () => store.list(),
    'projects.get': ({ id, peek }) => store.get(id, peek === true),
    'projects.rename': ({ id, name }) => store.rename(id, name),
    'projects.setAside': async ({ id }) => ({ fileName: await store.setAside(id) }),
    'projects.save': async ({ id, meta, project, create, keepTime }) => {
      await store.save(id, meta, project, create, keepTime === true);
      return null;
    },
  };
  const invoke = async (channel: string, request: unknown): Promise<unknown> => {
    if (channel.startsWith('styleFolders.')) return { ok: true, value: [] };
    if (channel === 'app.log' || channel.startsWith('settings.write'))
      return { ok: true, value: null };
    const answer = answers[channel as keyof Answers] as
      ((request: unknown) => Promise<unknown>) | undefined;
    if (answer === undefined) throw new Error(`No answer to ${channel}`);
    try {
      const code = await before(channel);
      if (code !== null) throw new OrdError(code, 'Refused by the test.');
      return { ok: true, value: await answer(request) };
    } catch (error) {
      if (!(error instanceof OrdError)) throw error;
      return { ok: false, error: { code: error.code, message: error.message } };
    }
  };
  return {
    ord: { invoke, on: () => () => {} } as unknown as OrdBridge,
    fileOf: (id) => path.join(folder, `${id}.json`),
  };
}

/** The projects in `folder` as another computer's app sees them: a store of its own. */
export function anotherComputer(folder: string): ProjectStore {
  return new ProjectStore(
    () => folder,
    () => {},
  );
}
