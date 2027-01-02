import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, newProjectId } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { flushProjects } from '../src/project/project-files.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK, withElement } from './project-fixtures.ts';
import { ID_A, ID_B, META, OTHER_META, PLAY, page } from './project-files-fake.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const LOUDNESS = { key: 'mix', lufs: -14, peak: 0.5 };
const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

const hosts: ProjectHost[] = [];
const host = (id?: string): ProjectHost => {
  const made = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
  hosts.push(made);
  return made;
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  for (const made of hosts.splice(0)) made.dispose();
  await flushProjects();
  vi.useRealTimers();
  delete (globalThis as unknown as { window?: unknown }).window;
});

const FILES = ['no file', 'a file', 'an unusable file'] as const;
type FileKind = (typeof FILES)[number];

async function opened(kind: FileKind) {
  const fake = page();
  const first = host();
  await first.ready();
  first.attach(FACTS, context, LOAD_LOOK);
  const project = JSON.parse(JSON.stringify(first.state!.committed)) as StudioProject;
  const projects = host(kind === 'no file' ? undefined : ID_A);
  if (kind !== 'no file') {
    const timeline = kind === 'a file' ? project.timeline : { video: [{ id: 'x' }] };
    fake.files.set(ID_A, { ...project, timeline });
    fake.metas.set(ID_A, { ...META, name: 'Mine' });
  }
  await projects.ready();
  fake.files.set(ID_B, project);
  fake.metas.set(ID_B, OTHER_META);
  projects.attach(FACTS, context, LOAD_LOOK);
  return { fake, projects, state: projects.state!, other: JSON.stringify(project) };
}

interface Dragged {
  show(state: StudioState): void;
  putBack(state: StudioState): void;
  finish(state: StudioState): void;
  cancel(state: StudioState): void;
}
const CLIP: Dragged = {
  show: (state) =>
    state.preview({ timeline: withElement(state.committed.timeline, 'text').timeline }),
  putBack: (state) => state.preview({ timeline: structuredClone(state.committed.timeline) }),
  finish: (state) => state.finish('Move'),
  cancel: (state) => void state.cancel(),
};
const FLAG: Dragged = {
  show: (state) => state.dragInOut({ in: 19_000, out: null }),
  putBack: (state) => state.dragInOut(state.committed.inOut),
  finish: (state) => void state.commitInOut(),
  cancel: (state) => state.cancelInOut(),
};

const MEANWHILE = {
  nothing: () => {},
  loudness: ({ state }) => state!.setLoudness(LOUDNESS),
  fit: (projects) => {
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 5000 } };
    expect(projects.attach(longer, context, LOAD_LOOK).origin).toBe('fitted');
  },
  import: ({ state }) => {
    expect(state!.commit({ layoutPresetId: 'imported' }, 'Import').ok).toBe(true);
  },
} satisfies Record<string, (projects: ProjectHost) => void>;

const ENDS: Record<string, (drag: Dragged, projects: ProjectHost) => void | Promise<void>> = {
  kept: (drag, { state }) => drag.finish(state!),
  'taken back': (drag, { state }) => drag.cancel(state!),
  'put back': (drag, { state }) => {
    drag.putBack(state!);
    drag.finish(state!);
  },
  dropped: async (_drag, { file }) => void (await file.switchTo(ID_B)),
};

// `-`: no write. `anew`: the unusable file is set aside and a new one made. `keep`: the file is
// replaced and keeps the time of the last edit, which every other write moves.
type Written = '-' | 'new' | 'anew' | 'edit' | 'keep';
type Row = [FileKind, string, Record<keyof typeof MEANWHILE, Written>];
const TABLE: Row[] = [
  ['no file', 'kept', { nothing: 'new', loudness: 'new', fit: 'new', import: 'new' }],
  ['no file', 'taken back', { nothing: '-', loudness: '-', fit: '-', import: 'new' }],
  ['no file', 'put back', { nothing: '-', loudness: '-', fit: '-', import: 'new' }],
  ['no file', 'dropped', { nothing: '-', loudness: '-', fit: '-', import: 'new' }],
  ['a file', 'kept', { nothing: 'edit', loudness: 'edit', fit: 'edit', import: 'edit' }],
  ['a file', 'taken back', { nothing: '-', loudness: 'keep', fit: '-', import: 'edit' }],
  ['a file', 'put back', { nothing: '-', loudness: 'keep', fit: '-', import: 'edit' }],
  ['a file', 'dropped', { nothing: '-', loudness: 'keep', fit: '-', import: 'edit' }],
  ['an unusable file', 'kept', { nothing: 'anew', loudness: 'anew', fit: 'anew', import: 'anew' }],
  ['an unusable file', 'taken back', { nothing: '-', loudness: '-', fit: '-', import: 'anew' }],
  ['an unusable file', 'put back', { nothing: '-', loudness: '-', fit: '-', import: 'anew' }],
  ['an unusable file', 'dropped', { nothing: '-', loudness: '-', fit: '-', import: 'anew' }],
];

const CASES = TABLE.flatMap(([kind, end, row]) =>
  (Object.keys(row) as (keyof typeof MEANWHILE)[]).flatMap((meanwhile) =>
    // `switchTo` refuses while a clip is dragged, so only the drag of a flag can be dropped.
    (end === 'dropped' ? (['flag'] as const) : (['clip', 'flag'] as const)).map(
      (what) => [kind, what, end, meanwhile, row[meanwhile]] as const,
    ),
  ),
);

describe('what is written of a drag', () => {
  it.each(CASES)('%s, a %s %s, meanwhile %s: %s', async (kind, what, end, meanwhile, written) => {
    const { fake, projects, state, other } = await opened(kind);
    const drag = what === 'clip' ? CLIP : FLAG;
    const before = Date.now();
    fake.saved.set(ID_A, before);
    vi.setSystemTime(before + 60_000);

    drag.show(state);
    MEANWHILE[meanwhile](projects);
    if (end !== 'dropped') drag.show(state);
    await ENDS[end]!(drag, projects);
    await flushProjects();
    await flushProjects();

    const saves = fake.calls.filter((call) => call.channel === 'projects.save');
    const ids = new Set(saves.map((call) => call.request.id));
    expect(ids.size).toBe(written === '-' ? 0 : 1);
    const id = [...ids][0] ?? ID_A;
    if (kind !== 'no file') expect(id).toBe(ID_A);
    expect(fake.aside).toHaveLength(written === 'anew' ? 1 : 0);
    expect(saves[0]?.request.create ?? false).toBe(written === 'new' || written === 'anew');
    const moved = written === 'new' || written === 'anew' || written === 'edit';
    expect(fake.saved.get(id)).toBe(moved ? before + 60_000 : before);
    if (written !== '-') {
      const file = fake.files.get(id) as StudioProject;
      expect(file.loudness).toEqual(meanwhile === 'loudness' ? LOUDNESS : null);
      expect(file.layoutPresetId === 'imported').toBe(meanwhile === 'import');
    }
    expect(JSON.stringify(fake.files.get(ID_B))).toBe(other);

    if (end === 'dropped') return;
    state.commit({ skipIntro: !state.committed.skipIntro }, 'Edit');
    await flushProjects();
    expect(fake.files.get(projects.id!)).toEqual(JSON.parse(JSON.stringify(state.committed)));
    expect(state.committed.loudness).toEqual(meanwhile === 'loudness' ? LOUDNESS : null);
  });
});

describe('a loudness measured for a draft that is saved as a version', () => {
  const written = (calls: { channel: string }[]) =>
    calls.filter((call) => call.channel === 'projects.save').length;

  it('is in the file made, and not written again', async () => {
    const { fake, projects, state } = await opened('no file');
    state.setLoudness(LOUDNESS);
    await projects.file.saveAs('Mine', newProjectId());
    state.say('Saved');
    await flushProjects();
    expect(written(fake.calls)).toBe(1);
    expect(fake.files.get(projects.id!)).toMatchObject({ loudness: LOUDNESS });
  });

  it('is written once the file is there when it came while that was made', async () => {
    const { fake, projects, state } = await opened('no file');
    let open = (): void => {};
    fake.state.saveGate = new Promise((resolve) => (open = resolve));
    const saving = projects.file.saveAs('Mine', newProjectId());
    await vi.waitFor(() => expect(written(fake.calls)).toBe(1));
    state.setLoudness(LOUDNESS);
    fake.state.saveGate = null;
    open();
    await saving;
    await flushProjects();
    expect(fake.calls.at(-1)!.request.keepTime).toBe(true);
    expect(fake.files.get(projects.id!)).toMatchObject({ loudness: LOUDNESS });
  });
});

describe('the website data of a project saved as another version', () => {
  it('is in both files, and changed in one alone afterwards', async () => {
    const { fake, projects, state } = await opened('a file');
    const website = { boards: [], avatars: [], pictures: [] };
    state.commit({ website }, 'Keep website data');
    await flushProjects();
    await projects.file.saveAs('Second', newProjectId());
    const second = projects.id!;
    expect(second).not.toBe(ID_A);
    const newer = { ...website, avatars: [{ userId: 1, sha256: 'a'.repeat(64) }] };
    projects.state!.commit({ website: newer }, 'Update website data');
    await flushProjects();
    expect(fake.files.get(second)).toMatchObject({ website: newer });
    expect((fake.files.get(ID_A) as StudioProject).website).toEqual(website);
    expect(projects.website).toEqual(newer);
  });
});
