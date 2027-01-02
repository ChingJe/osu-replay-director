/**
 * The look the playback of a project host is loaded with before the project has started: a new
 * project's is what new projects start with, and a saved project opens with the look it was saved
 * with. Before either has started, the thumbnail whose board is asked for is the one new projects
 * start with too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOARD_ORDER_KEY,
  LEADERBOARD_SIZE_KEY,
  builtinSceneLooks,
  newThumbnailDesign,
} from '@ord/core';
import type { ProjectMeta, ProjectPlay, ThumbnailDesign } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldSeed } from '@ord/core/edit';
import { until } from '../../../test-support/timing.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { projectBoardQueries } from '../src/playback/project-boards.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { flushProjects } from '../src/project/project-files.ts';
import type { OpenedProject, ProjectLook } from '../src/project/project.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import type { StartLookSource } from '../src/layout-presets/start-seed.ts';
import type { Begin } from '../src/studio/versions/project-host.ts';
import { FACTS, LOAD_LOOK, editContext, loadProject } from './project-fixtures.ts';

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

/** The default thumbnail with `value` for its board option `key`: a thumbnail that asks for another board. */
function thumbnailWith(key: string, value: string): ThumbnailDesign {
  const design = newThumbnailDesign();
  return { ...design, options: { ...design.options, [key]: value } };
}

/**
 * All that new projects start with: the seed `START`, not the default intro skip, and a thumbnail
 * that asks for another board than the default one.
 */
const START_LOOK = {
  seed: START,
  skipIntro: !DEFAULT_PREFS.playback.skipIntro,
  thumbnail: thumbnailWith(BOARD_ORDER_KEY, 'score'),
};

const START_SOURCE: StartLookSource = { seed: () => START, look: () => START_LOOK };

/** What new projects start with after the settings changed: all of it other than `START_LOOK`. */
const CHANGED_LOOK = {
  seed: playfieldSeed({ ...DEFAULT_PREFS, skinId: 'builtin:neon' }),
  skipIntro: DEFAULT_PREFS.playback.skipIntro,
  thumbnail: thumbnailWith(LEADERBOARD_SIZE_KEY, '25'),
};
const CHANGED_SOURCE: StartLookSource = { seed: () => CHANGED_LOOK.seed, look: () => CHANGED_LOOK };

/** The boards a project with no time line yet asks for with the thumbnail `thumbnail`. */
const boardsOf = (thumbnail: ThumbnailDesign) =>
  projectBoardQueries({ video: [] }, 'horizontal', thumbnail);

/** The projects the main process keeps, by id. */
let files: Map<string, unknown>;
/** The ids of the projects asked for, in order. */
let requested: string[];
/** What a read of a project waits for before it answers; null: it answers at once. */
let held: Promise<void> | null;
/** How many of the next reads of a project fail. */
let failing: number;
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
      requested.push(request.id!);
      if (failing > 0) {
        failing -= 1;
        return Promise.reject(new Error('read failed'));
      }
      return (held ?? Promise.resolve()).then(() => {
        const project = files.get(request.id!);
        return project === undefined
          ? { status: 'missing' }
          : { status: 'ok', project, meta: META, modifiedAt: 1, version: 2 };
      });
    }
    return Promise.reject(new Error(`unexpected call: ${channel}`));
  },
  onEvent: () => () => {},
}));

beforeEach(() => {
  files = new Map();
  requested = [];
  held = null;
  failing = 0;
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

function host(begin: Begin, id?: string, source: StartLookSource = START_SOURCE): ProjectHost {
  const made = new ProjectHost(
    { play: PLAY, id },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    begin,
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    source,
  );
  hosts.push(made);
  return made;
}

/**
 * A start that waits until it is let go, and then starts the project with `seed` and what `look`
 * gives of its look.
 */
function heldBegin(
  seed: PlayfieldSeed,
  look: Partial<ProjectLook> = {},
): {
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
      release = () => resolve({ ...opened, seed, look: { ...opened.look, ...look } });
    });
  };
  return { begin, begun: asked, release: () => release() };
}

describe('the record of what a version was made with', () => {
  it('is kept when the project is fitted to a play loaded again', async () => {
    const madeChanges = { 'thumb:order': ['a'] };
    const stored = { ...loadProject('k', builtinSceneLooks()), madeChanges };
    files.set(ID, JSON.parse(JSON.stringify(stored)));
    const made = host((opened) => Promise.resolve(opened), ID);
    await made.ready();
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 4000 } };
    made.attach(FACTS, () => editContext(FACTS), LOAD_LOOK);
    const { state, origin } = made.attach(longer, () => editContext(longer), LOAD_LOOK);
    expect(origin).toBe('fitted');
    expect(state.project.madeChanges).toEqual(madeChanges);
  });
});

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

  it('has the intro skip new projects start with while a new project starts', async () => {
    const { begin, begun, release } = heldBegin(START, {
      skipIntro: DEFAULT_PREFS.playback.skipIntro,
    });
    const made = host(begin);
    expect(made.look.skipIntro).toBe(START_LOOK.skipIntro);
    const ready = made.ready();
    await begun;
    expect(made.look.skipIntro).toBe(START_LOOK.skipIntro);
    release();
    await ready;
    // Once started, the project's own intro skip.
    expect(made.look.skipIntro).toBe(DEFAULT_PREFS.playback.skipIntro);
  });

  it('asks for the board of the thumbnail new projects start with while a new project starts', async () => {
    expect(boardsOf(START_LOOK.thumbnail)).not.toEqual(boardsOf(newThumbnailDesign()));
    const thumbnail = thumbnailWith(LEADERBOARD_SIZE_KEY, '50');
    const { begin, begun, release } = heldBegin(START, { thumbnail });
    const made = host(begin);
    expect(made.boardQueries).toEqual(boardsOf(START_LOOK.thumbnail));
    const ready = made.ready();
    await begun;
    expect(made.boardQueries).toEqual(boardsOf(START_LOOK.thumbnail));
    release();
    await ready;
    // Once started, the board of the project's own thumbnail.
    expect(made.boardQueries).toEqual(boardsOf(thumbnail));
    // It is the thumbnail's, apart from the clips' (there are none).
    expect(made.boardsFor()).toEqual({ clips: [], thumbnail: boardsOf(thumbnail) });
  });

  it('is what new projects start with while a saved project is read, and the saved look after', async () => {
    const stored = JSON.parse(JSON.stringify(loadProject('k', builtinSceneLooks()))) as {
      timeline: EditTimeline;
      skipIntro: boolean;
      thumbnail: ThumbnailDesign;
    };
    const saved = { ...playfieldClipsOf(stored.timeline)[0]!.look, skinId: 'builtin:neon' };
    for (const clip of playfieldClipsOf(stored.timeline)) Object.assign(clip.look, saved);
    stored.thumbnail = thumbnailWith(LEADERBOARD_SIZE_KEY, '50');
    files.set(ID, stored);
    let read = (): void => {};
    held = new Promise((resolve) => {
      read = resolve;
    });
    const made = host(
      (opened) =>
        startNewProject(
          opened,
          { scenes: builtinSceneLooks(), autoPlay: true, prefs: DEFAULT_PREFS },
          { source: () => Promise.resolve(null) },
        ),
      ID,
    );
    const ready = made.ready();
    await until(() => requested.includes(ID), { what: 'the saved project asked for' });
    expect.soft(made.look).toEqual({ primary: START.look, skipIntro: START_LOOK.skipIntro });
    expect.soft(made.boardQueries).toEqual(boardsOf(START_LOOK.thumbnail));
    read();
    await ready;
    expect(made.look).toEqual({ primary: saved, skipIntro: stored.skipIntro });
    expect(made.boardQueries).toEqual(boardsOf(stored.thumbnail));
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

  /** A source whose answer can be changed, as the settings can while a project is open. */
  function changingSource(): { source: StartLookSource; change: () => void } {
    let now = START_SOURCE;
    return {
      source: { seed: () => now.seed(), look: () => now.look() },
      change: () => {
        now = CHANGED_SOURCE;
      },
    };
  }

  /** A start of a saved project as the app does it. */
  const savedBegin: Begin = (opened) =>
    startNewProject(
      opened,
      { scenes: builtinSceneLooks(), autoPlay: true, prefs: DEFAULT_PREFS },
      { source: () => Promise.resolve(null) },
    );

  it('keeps its own values when what new projects start with changes after a new project started', async () => {
    const started = playfieldSeed({ ...DEFAULT_PREFS, skinId: 'builtin:classic' });
    const thumbnail = thumbnailWith(LEADERBOARD_SIZE_KEY, '50');
    const { begin, begun, release } = heldBegin(started, { skipIntro: false, thumbnail });
    const { source, change } = changingSource();
    const made = host(begin, undefined, source);
    const ready = made.ready();
    await begun;
    release();
    await ready;
    change();
    expect(made.look).toEqual({ primary: started.look, skipIntro: false });
    expect(made.boardQueries).toEqual(boardsOf(thumbnail));
    expect(boardsOf(thumbnail)).not.toEqual(boardsOf(CHANGED_LOOK.thumbnail));
  });

  it('keeps its own values when what new projects start with changes after a saved project started', async () => {
    const stored = JSON.parse(JSON.stringify(loadProject('k', builtinSceneLooks()))) as {
      timeline: EditTimeline;
      skipIntro: boolean;
      thumbnail: ThumbnailDesign;
    };
    const saved = { ...playfieldClipsOf(stored.timeline)[0]!.look, skinId: 'builtin:classic' };
    for (const clip of playfieldClipsOf(stored.timeline)) Object.assign(clip.look, saved);
    stored.skipIntro = !CHANGED_LOOK.skipIntro;
    stored.thumbnail = thumbnailWith(LEADERBOARD_SIZE_KEY, '50');
    files.set(ID, stored);
    const { source, change } = changingSource();
    const made = host(savedBegin, ID, source);
    await made.ready();
    change();
    expect(made.look).toEqual({ primary: saved, skipIntro: stored.skipIntro });
    expect(made.boardQueries).toEqual(boardsOf(stored.thumbnail));
  });

  it('is what new projects start with after a failed start, and the saved look once a retry succeeds', async () => {
    const stored = JSON.parse(JSON.stringify(loadProject('k', builtinSceneLooks()))) as {
      timeline: EditTimeline;
      skipIntro: boolean;
      thumbnail: ThumbnailDesign;
    };
    const saved = { ...playfieldClipsOf(stored.timeline)[0]!.look, skinId: 'builtin:classic' };
    for (const clip of playfieldClipsOf(stored.timeline)) Object.assign(clip.look, saved);
    stored.thumbnail = thumbnailWith(LEADERBOARD_SIZE_KEY, '50');
    files.set(ID, stored);
    failing = 1;
    const made = host(savedBegin, ID);
    await expect(made.ready()).rejects.toThrow('read failed');
    expect(made.look).toEqual({ primary: START.look, skipIntro: START_LOOK.skipIntro });
    expect(made.boardQueries).toEqual(boardsOf(START_LOOK.thumbnail));
    await made.ready();
    expect(made.look).toEqual({ primary: saved, skipIntro: stored.skipIntro });
    expect(made.boardQueries).toEqual(boardsOf(stored.thumbnail));
  });
});

describe('the shape of a project host', () => {
  const project = () => JSON.parse(JSON.stringify(loadProject('k', builtinSceneLooks())));

  it.each([
    ['of a horizontal project', () => project(), 'horizontal'],
    [
      'of a vertical project',
      () => ({ ...project(), timeline: { shape: 'vertical', ...project().timeline } }),
      'vertical',
    ],
    [
      'of a vertical project whose time line cannot be used',
      () => ({ ...project(), timeline: { shape: 'vertical', video: [{ id: 'x' }] } }),
      'vertical',
    ],
  ])('is that %s, before the playback loads and after', async (_name, stored, shape) => {
    files.set(ID, stored());
    const made = host((opened) => Promise.resolve(opened), ID);
    expect(made.shape).toBe('horizontal');
    await made.ready();
    expect(made.shape).toBe(shape);
    const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });
    made.attach(FACTS, context, LOAD_LOOK);
    expect(made.shape).toBe(shape);
  });
});
