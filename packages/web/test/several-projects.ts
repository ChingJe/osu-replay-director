/** The Projects tab on the fake document, with a main process that keeps the projects in memory. */
import { vi } from 'vitest';
import type { ApiErrorCode, LibraryProblem, ProjectExportPlan, ProjectSummary } from '@ord/core';
import { LibraryProjects } from '../src/shell/projects/library-projects.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const HASHES = { a: 'a'.repeat(32), b: 'b'.repeat(32) };

function projectOf(id: string, play: 'a' | 'b' | null, modifiedAt: number): ProjectSummary {
  return {
    id,
    meta:
      play === null
        ? null
        : {
            name: `Cut ${id}`,
            plays: [{ kind: 'replay', hash: HASHES[play] }],
            title: `Song ${play}`,
            subtitle: '',
            beatmapMd5: null,
            durationMs: 1000,
            mediaCount: 0,
            createdAt: 0,
          },
    modifiedAt,
    bytes: 10,
    damaged: play === null,
  };
}

/** Listed in this order: the play a with a1, a2 and a3, the play b with b1, and x1, which cannot be read. */
export const LISTED = ['a1', 'a2', 'a3', 'b1', 'x1'];

export const PLAN: ProjectExportPlan = {
  assets: [],
  replays: [{ hash: HASHES.b, player: '', replay: null, bytes: 100 }],
  beatmapSet: null,
  website: null,
};

/** What an export answers. */
const written = (id: unknown) => ({
  fileName: `${String(id)}.ordproject`,
  unread: [],
  notices: [],
});

/** `plans`: what a project can take along where it is not {@link PLAN}, by its id. */
export async function openProjects(
  reachable = true,
  problem: LibraryProblem | null = null,
  plans: Readonly<Record<string, ProjectExportPlan>> = {},
) {
  installFakeDom();
  let projects = [
    projectOf('a1', 'a', 9),
    projectOf('a2', 'a', 8),
    projectOf('a3', 'a', 7),
    projectOf('b1', 'b', 6),
    projectOf('x1', null, 5),
  ];
  let changed = (): void => {};
  /** What a call with this key ("projects.delete a1") fails with. */
  const failures = new Map<string, [ApiErrorCode, string]>();
  /** What an export with this key ("projects.exportFile a1") answers beside the usual. */
  const answers = new Map<string, { unread?: string[]; notices?: string[] }>();
  /** While set, the list fails as it does without the library folder. */
  const unreachable = { list: !reachable };
  /** What the tab gave to be told as an error. */
  const errors: unknown[] = [];
  /** What is wrong with the library, when the list cannot be read. */
  const told = { problem };
  /** The problems the tab gave to be shown above the lists. */
  const problems: (LibraryProblem | null)[] = [];
  const calls: { channel: string; request: Record<string, unknown> }[] = [];
  const invoke = vi.fn(async (channel: string, request: Record<string, unknown>) => {
    calls.push({ channel, request });
    const failure = failures.get(`${channel} ${String(request.id)}`);
    if (failure !== undefined)
      return { ok: false, error: { code: failure[0], message: failure[1] } };
    if (channel === 'projects.list' && unreachable.list)
      return { ok: false, error: { code: 'FOLDER_UNREACHABLE', message: 'No library.' } };
    if (channel === 'library.problem') return { ok: true, value: told.problem };
    if (channel === 'projects.list') return { ok: true, value: [...projects] };
    if (channel === 'projects.delete') {
      projects = projects.filter((project) => project.id !== request.id);
      changed();
      return { ok: true, value: null };
    }
    if (channel === 'projects.exportPlan')
      return { ok: true, value: plans[String(request.id)] ?? PLAN };
    const answer = answers.get(`${channel} ${String(request.id)}`);
    if (channel === 'projects.exportFile')
      return { ok: true, value: { ...written(request.id), ...answer } };
    if (channel === 'projects.pickExportFolder')
      return { ok: true, value: { token: 'folder', path: '/out' } };
    if (channel === 'projects.exportInto')
      return { ok: true, value: { ...written(request.id), ...answer } };
    throw new Error(`An unexpected call: ${channel}`);
  });
  vi.stubGlobal('window', {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    ord: {
      invoke,
      on: (event: string, listener: () => void) => {
        if (event === 'projects.changed') changed = listener;
        return () => {};
      },
    },
  });
  const settings = { confirmDelete: true, exporting: false };
  const heard: (string | null)[] = [];
  /** What the library screen has listed of beatmaps and replays. */
  const listed: { sets: never[]; replays: never[] } = { sets: [], replays: [] };
  const library = new LibraryProjects({
    index: () => listed,
    play: () => {},
    onSelect: () => heard.push(library.heardProject()?.id ?? null),
    onProblem: (problem) => void problems.push(problem),
    onError: (error) => void errors.push(error),
    deleting: {
      confirmDelete: () => settings.confirmDelete,
      stopConfirming: () => {
        settings.confirmDelete = false;
      },
      exporting: () => settings.exporting,
    },
  });
  const element = library.tab.element as unknown as FakeElement;
  FakeElement.body.append(element);
  const settled = async (): Promise<void> => {
    for (let turn = 0; turn < 60; turn++) await Promise.resolve();
  };
  library.setShown(true, '');
  await settled();

  const one = (selector: string): FakeElement => {
    const found = FakeElement.body.querySelector(selector);
    if (found === null) throw new Error(`No ${selector}`);
    return found;
  };
  const row = (id: string): FakeElement => one(`[data-project="${id}"]`);
  const NO_KEYS = { shiftKey: false, ctrlKey: false, altKey: false };
  return {
    library,
    listed,
    settings,
    failures,
    answers,
    unreachable,
    errors,
    state: told,
    problems,
    calls,
    heard,
    settled,
    one,
    row,
    /** What is in the library now. */
    kept: () => projects.map((project) => project.id),
    selected: () => library.tab.selected().map((project) => project.id),
    /** What the rows and the count show of the selection. */
    marked: () =>
      allOf(element, '[data-project]')
        .filter((entry) => entry.getAttribute('aria-selected') === 'true')
        .map((entry) => entry.dataset.project),
    count: () => one('[id="project-count"]').textContent,
    click: (target: FakeElement, keys: object = {}) =>
      target.dispatch('click', { ...NO_KEYS, ...keys }),
    key: (target: FakeElement, key: string, keys: object = {}) =>
      target.dispatch('keydown', { ...NO_KEYS, repeat: false, key, ...keys }),
    async listAgain() {
      changed();
      await settled();
    },
    async goneElsewhere(id: string) {
      projects = projects.filter((project) => project.id !== id);
      changed();
      await settled();
    },
    called: (channel: string) =>
      calls.filter((call) => call.channel === channel).map((call) => call.request.id),
    toasts: () =>
      allOf(FakeElement.body, '.toast')
        .filter((toast) => !toast.classList.contains('is-leaving'))
        .map((toast) => toast.textContent),
    named: (dialog: string) =>
      allOf(one(`[data-dialog="${dialog}"]`), '[data-named]').map((line) => line.dataset.named),
    async press(dialog: string, action: string) {
      one(`[data-dialog="${dialog}"] [data-action="${action}"]`).click();
      await settled();
    },
    open: (dialog: string) => FakeElement.body.querySelector(`[data-dialog="${dialog}"]`) !== null,
  };
}
