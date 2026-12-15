// A failure while a followed look is put in the project is contained: it reaches neither the
// listeners of the studio nor the caller of an edit, the link does not count as applied (the next
// state of the link tries again) and the person is told once.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDIT_LIMITS } from '@ord/core/edit';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { DRAFT_RETRY_MS } from '../src/project/style-link-apply.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LookFolder,
  comboOf,
  lookPort,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';

const broken = vi.hoisted(() => ({ registry: false, drafts: false, missing: false }));

// The registry the merge reads styles from, which can lose a style (a pack uninstalled).
vi.mock('../src/project/style-swap.ts', async (original) => {
  const real = await original<typeof import('../src/project/style-swap.ts')>();
  return {
    ...real,
    swapContext: () => {
      const context = real.swapContext();
      if (!broken.registry) return context;
      return {
        ...context,
        styles: {
          ...context.styles,
          get: () => {
            throw new Error('the style is gone');
          },
        },
      };
    },
  };
});

// Getting the drafts of a version ready, which can reject (a font that cannot be loaded).
vi.mock('../src/project/style-link-pictures.ts', async (original) => {
  const real = await original<typeof import('../src/project/style-link-pictures.ts')>();
  return {
    ...real,
    prepareDrafts: (...args: Parameters<typeof real.prepareDrafts>) =>
      broken.drafts
        ? Promise.reject(new Error('a font failed'))
        : broken.missing
          ? Promise.resolve(false)
          : real.prepareDrafts(...args),
  };
});

const SPEC: VersionSpec = {
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent: '#112233', sizes: {}, boxes: {}, accents: {} },
};
const spec = (change: (copy: VersionSpec) => void = () => {}): VersionSpec => {
  const copy = structuredClone(SPEC);
  change(copy);
  return copy;
};

/** The tries the follower asks to be made later, to be run by the test. */
function clock() {
  const waits: { ms: number; run: () => void; cancelled: boolean; ran: boolean }[] = [];
  return {
    waits,
    after: (ms: number, run: () => void) => {
      const wait = { ms, run, cancelled: false, ran: false };
      waits.push(wait);
      return () => {
        wait.cancelled = true;
      };
    },
    /** Runs the oldest try still waiting. */
    async fire(): Promise<void> {
      const wait = waits.find((candidate) => !candidate.cancelled && !candidate.ran);
      if (wait !== undefined) {
        wait.ran = true;
        wait.run();
      }
      await settle();
    },
  };
}

/** A folder with its first version applied, a project drawn in it, and a follower that says what it tells the person. */
async function open(after?: (ms: number, run: () => void) => () => void) {
  const folder = new LookFolder();
  const v1 = folder.save(spec());
  folder.applied = folder.appliedAs(1);
  const link = lookPort(folder);
  const state = studioState(studioProjectIn(v1));
  const told: string[] = [];
  const links = new StyleLinks(
    () => 'p1',
    link.port,
    (message) => told.push(message),
    after,
  );
  links.attach(state);
  links.sync(false);
  await until(() => links.states().length === 1, { what: 'the link known' });
  await settle();
  const save = (accent: string) => {
    const made = folder.save(spec((s) => (s.layout.accent = accent)));
    link.emit(folder.state);
    return made;
  };
  return { folder, link, state, links, told, save };
}

const accentOf = (state: ReturnType<typeof studioState>) => comboOf(state.committed).theme.accent;

beforeEach(() => {
  setInstalledPacks([]);
  broken.registry = false;
  broken.drafts = false;
  broken.missing = false;
});
afterEach(() => {
  setInstalledPacks([]);
  broken.registry = false;
  broken.drafts = false;
  broken.missing = false;
});

describe('a version that cannot be put in', () => {
  it('leaves the project as it was, tells the person once, and is tried again by the next state', async () => {
    const { folder, link, state, links, told, save } = await open();
    const before = state.committed;
    broken.registry = true;
    const made = save('#445566');
    await settle();
    expect(state.committed).toBe(before);
    expect(told).toHaveLength(1);
    expect(folder.told).toEqual([]);
    // The state comes again (the main process sends it every few seconds): still broken, told once.
    link.emit(folder.state);
    await settle();
    link.emit({ ...folder.state, revision: folder.state.revision + 1 });
    await settle();
    expect(told).toHaveLength(1);
    // The style is back: the same version is put in.
    broken.registry = false;
    link.emit({ ...folder.state, revision: folder.state.revision + 2 });
    await until(() => accentOf(state) === '#445566', { what: 'the version retried' });
    await settle();
    expect(comboOf(state.committed).styleId).toBe(folder.draft('styles/combo', made.n));
    expect(folder.told).toEqual([2]);
    links.dispose();
  });

  it('does not reach the caller of an edit that puts an older version back', async () => {
    const { folder, link, state, links, told, save } = await open();
    save('#445566');
    await until(() => accentOf(state) === '#445566', { what: 'version 2 drawn' });
    await settle();
    broken.registry = true;
    const id = comboOf(state.committed).id;
    const heard: string[] = [];
    state.subscribe((change) => heard.push(change));
    // The person gives the clip a style of version 1: the follower puts it right again, and cannot.
    expect(() =>
      state.edit({ op: 'setLook', clips: [id], styleId: folder.draft('styles/combo', 1) }),
    ).not.toThrow();
    expect(heard).toContain('project');
    expect(told).toHaveLength(1);
    // The link does not count as applied: the next state of the link puts the version right.
    broken.registry = false;
    link.emit({ ...folder.state, revision: folder.state.revision + 1 });
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', 2), {
      what: 'the version put right',
    });
    links.dispose();
  });

  it('is not an unhandled rejection when the drafts cannot be made ready, and is tried again', async () => {
    const { folder, link, state, links, told, save } = await open();
    broken.drafts = true;
    save('#445566');
    await settle();
    expect(accentOf(state)).toBe('#112233');
    expect(told).toHaveLength(1);
    link.emit({ ...folder.state, revision: folder.state.revision + 1 });
    await settle();
    expect(told).toHaveLength(1);
    broken.drafts = false;
    link.emit({ ...folder.state, revision: folder.state.revision + 2 });
    await until(() => accentOf(state) === '#445566', { what: 'the version retried' });
    links.dispose();
  });
});

describe('the drafts of a version that cannot be had', () => {
  it('are tried for again after a longer wait each time, then the person is told once', async () => {
    const later = clock();
    const { folder, link, state, links, told, save } = await open(later.after);
    broken.missing = true;
    save('#445566');
    await settle();
    expect(later.waits.map((wait) => wait.ms)).toEqual([DRAFT_RETRY_MS[0]]);
    expect(told).toEqual([]);
    for (let round = 1; round < DRAFT_RETRY_MS.length; round++) {
      await later.fire();
      expect(later.waits.at(-1)!.ms).toBe(DRAFT_RETRY_MS[round]);
      expect(told).toEqual([]);
    }
    // The last try fails: the person is told, and no more tries are asked for.
    await later.fire();
    expect(told).toHaveLength(1);
    expect(later.waits).toHaveLength(DRAFT_RETRY_MS.length);
    // The state sent again does not start another round, nor tell again.
    link.emit({ ...folder.state, revision: folder.state.revision + 1 });
    await settle();
    expect(later.waits).toHaveLength(DRAFT_RETRY_MS.length);
    expect(told).toHaveLength(1);
    expect(accentOf(state)).toBe('#112233');
    links.dispose();
  });

  it('are put in by the try that finds them, and nothing is told', async () => {
    const later = clock();
    const { state, links, told, save } = await open(later.after);
    broken.missing = true;
    save('#445566');
    await settle();
    await later.fire();
    broken.missing = false;
    await later.fire();
    await until(() => accentOf(state) === '#445566', { what: 'the version put in' });
    expect(told).toEqual([]);
    // No try is left waiting.
    expect(later.waits.filter((wait) => !wait.cancelled && !wait.ran)).toEqual([]);
    links.dispose();
  });
});

describe('a track that does not fit', () => {
  it('is told once', async () => {
    const folder = new LookFolder();
    const lean = folder.save(
      spec((s) => {
        s.layout.omit = ['pp'];
      }),
    );
    folder.applied = folder.appliedAs(1);
    const link = lookPort(folder);
    const project = studioProjectIn(lean);
    const filler = project.timeline.video[0]!;
    const full = {
      ...project,
      timeline: {
        ...project.timeline,
        video: [
          ...project.timeline.video,
          ...Array.from(
            { length: EDIT_LIMITS.videoTracks - project.timeline.video.length },
            (_, index) => ({
              ...filler,
              id: `filler-${index}`,
              name: `Filler ${index}`,
              clips: [],
            }),
          ),
        ],
      },
    };
    const state = studioState(full);
    const told: string[] = [];
    const links = new StyleLinks(
      () => 'p1',
      link.port,
      (message) => told.push(message),
    );
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1, { what: 'the link known' });
    await settle();
    folder.save(spec());
    link.emit(folder.state);
    await until(() => folder.told.length === 1, { what: 'the version told' });
    await settle();
    expect(told).toHaveLength(1);
    expect(state.committed.timeline.video.some((track) => track.id === 'pp')).toBe(false);
    // Another state of the link: the person has been told already.
    link.emit({ ...folder.state, revision: folder.state.revision + 1 });
    await settle();
    expect(told).toHaveLength(1);
    links.dispose();
  });
});
