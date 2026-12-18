/**
 * The look the playback of a project host is loaded with before the project has started: a new
 * project's is what new projects start with, and a saved project opens with the look it was saved
 * with.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { ProjectMeta, ProjectPlay } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldSeed } from '@ord/core/edit';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { flushProjects } from '../src/project/project-files.ts';
import type { OpenedProject } from '../src/project/project.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import type { Begin } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK, loadProject } from './project-fixtures.ts';

vi.mock('../src/ui/toast.ts', () => ({ showToast: () => ({ dismiss: () => {} }) }));

const PLAY: ProjectPlay = { kind: 'auto', md5: 'b'.repeat(32) };
const META: ProjectMeta = {
  name: 'Song',
  plays: [PLAY],
  title: 'Song',
  subtitle: 'Auto',
  beatmapMd5: null,
  durationMs: 1000,
  mediaCount: 0,
  createdAt: 5,
};
const ID = 'aaaaaaaaaaaa';

/** What new projects start with: not the default skin, so that it cannot be mistaken for it. */
const START = playfieldSeed({ ...DEFAULT_PREFS, skinId: 'builtin:flat' });

/** The projects the main process keeps, by id. */
let files: Map<string, unknown>;
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string, request: { id?: string }) => {
    if (channel === 'projects.list') {
      return Promise.resolve(
        [...files.keys()].map((id) => ({
          id,
          meta: META,
          modifiedAt: 1,
          bytes: 10,
          damaged: false,
        })),
      );
    }
    if (channel === 'projects.get') {
      const project = files.get(request.id!);
      return Promise.resolve(
        project === undefined
          ? { status: 'missing' }
          : { status: 'ok', project, meta: META, modifiedAt: 1, version: 2 },
      );
    }
    return Promise.reject(new Error(`unexpected call: ${channel}`));
  },
  onEvent: () => () => {},
}));

beforeEach(() => {
  files = new Map();
  (globalThis as unknown as { window: unknown }).window = { ord: {}, addEventListener: () => {} };
});

afterEach(async () => {
  await flushProjects();
  delete (globalThis as unknown as { window?: unknown }).window;
});

const hosts: ProjectHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

function host(begin: Begin, id?: string): ProjectHost {
  const made = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    begin,
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    () => START,
  );
  hosts.push(made);
  return made;
}

/** A start that waits until it is let go, and then starts the project with `seed`. */
function heldBegin(seed: PlayfieldSeed): {
  begin: Begin;
  begun: Promise<void>;
  release: () => void;
} {
  let release = (): void => {};
  let begun = (): void => {};
  const asked = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const begin = (opened: OpenedProject): Promise<OpenedProject> => {
    begun();
    return new Promise((resolve) => {
      release = () => resolve({ ...opened, seed });
    });
  };
  return { begin, begun: asked, release: () => release() };
}

describe('the look of a project host', () => {
  it('is what new projects start with while a new project starts', async () => {
    const started = playfieldSeed({ ...DEFAULT_PREFS, skinId: 'builtin:neon' });
    const { begin, begun, release } = heldBegin(started);
    const made = host(begin);
    expect(made.look.primary).toEqual(START.look);
    const ready = made.ready();
    await begun;
    expect(made.look.primary).toEqual(START.look);
    release();
    await ready;
    // Once started, the project's own seed (here not what new projects start with).
    expect(made.look.primary).toEqual(started.look);
  });

  it('is the saved look of a saved project, which opens as it was saved', async () => {
    const stored = JSON.parse(JSON.stringify(loadProject('k', builtinSceneLooks()))) as {
      timeline: EditTimeline;
      skipIntro: boolean;
    };
    const saved = { ...playfieldClipsOf(stored.timeline)[0]!.look, skinId: 'builtin:neon' };
    for (const clip of playfieldClipsOf(stored.timeline)) Object.assign(clip.look, saved);
    files.set(ID, stored);
    const made = host(
      (opened) =>
        startNewProject(
          opened,
          { scenes: builtinSceneLooks(), autoPlay: true, prefs: DEFAULT_PREFS },
          { source: () => Promise.resolve(null) },
        ),
      ID,
    );
    await made.ready();
    expect(made.look).toEqual({ primary: saved, skipIntro: stored.skipIntro });
    const { state, origin } = made.attach(
      FACTS,
      () => ({ mediaLengths: new Map(), resolvedRects: new Map() }),
      LOAD_LOOK,
    );
    expect(origin).toBe('kept');
    expect(state.committed.timeline).toEqual(stored.timeline);
    expect(made.look).toEqual({ primary: saved, skipIntro: stored.skipIntro });
  });
});
