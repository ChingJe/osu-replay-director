// A page whose main process keeps projects in memory, for the tests of how the page writes
// projects as files (`project-files*.test.ts`).
import type { ProjectMeta, ProjectPlay } from '@ord/core';
import { storedShapeOf } from '@ord/core/edit';

const AUTO_MD5 = 'b'.repeat(32);
export const PLAY: ProjectPlay = { kind: 'auto', md5: AUTO_MD5 };
export const META: ProjectMeta = {
  name: 'Song',
  plays: [PLAY],
  title: 'Song',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 5,
};
/** The facts of another version of the play (the versions of a play have different names). */
export const OTHER_META: ProjectMeta = { ...META, name: 'Other cut' };
export const ID_A = 'aaaaaaaaaaaa';
export const ID_B = 'bbbbbbbbbbbb';

export interface Call {
  channel: string;
  request: {
    id: string;
    project?: unknown;
    meta?: ProjectMeta;
    create?: boolean;
    keepTime?: boolean;
    name?: string;
  };
}

/** A page whose main process keeps projects in memory; `fail` makes the writes and renames fail. */
export function page() {
  const calls: Call[] = [];
  /** The projects by id. */
  const files = new Map<string, unknown>();
  const aside: unknown[] = [];
  /** What the list shows of a project; by default the facts of {@link META}. */
  const metas = new Map<string, ProjectMeta>();
  /** When each was edited last: a save with `keepTime` does not move it. */
  const saved = new Map<string, number>();
  const state: {
    fail: boolean;
    damaged: boolean;
    /** Every project read was made by a newer version. */
    newer: boolean;
    failGet: boolean;
    failAside: boolean;
    /** The code every rename fails with before the file is looked for, as a name that is not one. */
    renameError: string | null;
    asideGate: Promise<void> | null;
    /** Holds the answer to every read until it settles. */
    getGate: Promise<void> | null;
    /** Holds the answer to every save until it settles. */
    saveGate: Promise<void> | null;
  } = {
    fail: false,
    damaged: false,
    newer: false,
    failGet: false,
    failAside: false,
    renameError: null,
    asideGate: null,
    getGate: null,
    saveGate: null,
  };
  const refuse = new Set<string>();
  /** The ids whose files were written elsewhere: a save that replaces one is refused. */
  const changedElsewhere = new Set<string>();
  const events = new Map<string, Set<() => void>>();
  const emit = (event: string): void => {
    for (const listener of events.get(event) ?? []) listener();
  };
  const metaOf = (id: string): ProjectMeta => metas.get(id) ?? { ...META, name: `Version ${id}` };
  const shapeOfFile = (id: string) =>
    storedShapeOf((files.get(id) as { timeline?: unknown } | null)?.timeline);
  const ord = {
    invoke: async (channel: string, request: Call['request']) => {
      // The style folders the open project is linked to: none, and not part of what these tests count.
      if (channel.startsWith('styleFolders.')) return { ok: true, value: [] };
      if (channel === 'app.log') return { ok: true, value: null };
      calls.push({ channel, request });
      if (channel === 'projects.list') {
        return {
          ok: true,
          value: [...files.keys()].map((id) => ({
            id,
            meta: state.newer ? null : metaOf(id),
            modifiedAt: saved.get(id) ?? 1,
            bytes: 10,
            damaged: state.newer,
            ...(shapeOfFile(id) === 'vertical' ? { shape: 'vertical' } : {}),
            ...(state.newer ? { newer: { plays: metaOf(id).plays } } : {}),
          })),
        };
      }
      if (channel === 'projects.save') {
        await state.saveGate;
        if (state.fail || refuse.has(request.id))
          return { ok: false, error: { code: 'WRITE_FAILED', message: 'read-only' } };
        if (request.create === true && files.has(request.id)) {
          return { ok: false, error: { code: 'CONFLICT', message: 'taken' } };
        }
        if (
          request.create === true &&
          [...metas].some(
            ([other, meta]) =>
              other !== request.id && files.has(other) && meta.name === request.meta!.name,
          )
        ) {
          return { ok: false, error: { code: 'CONFLICT', message: 'name taken' } };
        }
        if (request.create === false && !files.has(request.id)) {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'gone' } };
        }
        if (request.create === false && changedElsewhere.has(request.id)) {
          return { ok: false, error: { code: 'CHANGED_ELSEWHERE', message: 'changed' } };
        }
        files.set(request.id, request.project);
        // A file that is replaced keeps its name and its time, as the main process keeps them.
        const kept = request.create === true ? undefined : metas.get(request.id);
        metas.set(
          request.id,
          kept === undefined
            ? request.meta!
            : { ...request.meta!, name: kept.name, createdAt: kept.createdAt },
        );
        if (kept === undefined || request.keepTime !== true) saved.set(request.id, Date.now());
        return { ok: true, value: null };
      }
      if (channel === 'projects.rename') {
        if (state.renameError !== null) {
          return { ok: false, error: { code: state.renameError, message: 'refused' } };
        }
        if (!files.has(request.id)) {
          return { ok: false, error: { code: 'NOT_FOUND', message: 'gone' } };
        }
        if (state.fail) return { ok: false, error: { code: 'WRITE_FAILED', message: 'read-only' } };
        const wanted = request.name!;
        if ([...metas].some(([other, meta]) => other !== request.id && meta.name === wanted)) {
          return { ok: false, error: { code: 'CONFLICT', message: `${wanted} is taken` } };
        }
        metas.set(request.id, { ...metaOf(request.id), name: wanted });
        return { ok: true, value: { id: request.id, meta: metaOf(request.id) } };
      }
      if (channel === 'projects.setAside') {
        await state.asideGate;
        if (state.failAside) return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        if (changedElsewhere.has(request.id)) {
          return { ok: false, error: { code: 'CHANGED_ELSEWHERE', message: 'changed' } };
        }
        if (files.has(request.id)) aside.push(files.get(request.id));
        files.delete(request.id);
        return { ok: true, value: { fileName: 'abc.json.damaged' } };
      }
      if (channel === 'projects.get') {
        await state.getGate;
        if (state.failGet) return { ok: false, error: { code: 'INTERNAL', message: 'busy' } };
        if (state.damaged) return { ok: true, value: { status: 'damaged' } };
        if (state.newer) return { ok: true, value: { status: 'newer' } };
        return files.has(request.id)
          ? {
              ok: true,
              value: {
                status: 'ok',
                project: files.get(request.id),
                meta: metaOf(request.id),
                modifiedAt: 1,
              },
            }
          : { ok: true, value: { status: 'missing' } };
      }
      throw new Error(channel);
    },
    on: (event: string, listener: () => void) => {
      const set = events.get(event) ?? new Set();
      events.set(event, set);
      set.add(listener);
      return () => set.delete(listener);
    },
  };
  const listeners: Array<() => void> = [];
  (globalThis as unknown as { window: unknown }).window = {
    ord,
    addEventListener: (_event: string, listener: () => void) => listeners.push(listener),
  };
  return { calls, files, aside, metas, saved, state, refuse, changedElsewhere, listeners, emit };
}
