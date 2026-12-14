// The tracks a followed look gives a project, and what is carried across a restart: a link gives the
// track of a place once only, only while the project holds something of the link, and a folder opened
// again after the program was closed is followed from the record of what was applied.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { random } from '../../../test-support/random.ts';
import { applyFolderChanges } from '../src/layout-presets/look-steps.ts';
import { holdsLink } from '../src/project/look-plan.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LookFolder,
  comboOf,
  editClip,
  lookPort,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';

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
/** A version whose layout has no pp element: it has no track for it. */
const lean = (change: (copy: VersionSpec) => void = () => {}): VersionSpec =>
  spec((s) => {
    s.layout.omit = ['pp'];
    change(s);
  });

const hasPpTrack = (project: StudioProject): boolean =>
  project.timeline.video.some((track) => track.id === 'pp');

/** The person deletes the pp track, as a step of the history. */
function deletePpTrack(state: StudioState): void {
  const { timeline } = state.committed;
  state.commit(
    { timeline: { ...timeline, video: timeline.video.filter((track) => track.id !== 'pp') } },
    'Delete track',
  );
}

/** A folder whose first version (made from `first`) is applied, a project drawn in it, and a follower. */
async function open(first: VersionSpec = spec()) {
  const folder = new LookFolder();
  const v1 = folder.save(first);
  folder.applied = folder.appliedAs(1);
  const link = lookPort(folder);
  const state = studioState(studioProjectIn(v1));
  const links = new StyleLinks(() => 'p1', link.port);
  links.attach(state);
  links.sync(false);
  await until(() => links.states().length === 1, { what: 'the link known' });
  await settle();
  const comes = async (version: VersionSpec, shown?: number): Promise<void> => {
    const made = shown === undefined ? folder.save(version) : null;
    if (shown !== undefined) folder.show(shown);
    const n = made?.n ?? shown!;
    link.emit(folder.state);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', n), {
      what: `version ${n} drawn`,
    });
    await settle();
  };
  return { folder, link, state, links, comes, v1 };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('the tracks of a look the page follows', () => {
  it('gives the track of a place once only, however the versions are looked at', async () => {
    const { folder, state, links, comes } = await open();
    expect(hasPpTrack(state.committed)).toBe(true);
    deletePpTrack(state);
    // The folder drops the element, the person looks at the first version, the folder brings it back.
    await comes(lean());
    await comes(spec(), 1);
    await comes(spec((s) => (s.layout.accent = '#445566')));
    await comes(lean(), 2);
    await comes(spec((s) => (s.layout.accent = '#778899')));
    expect(hasPpTrack(state.committed)).toBe(false);
    expect(folder.applied!.given).toContain('styles/pp');
    // The person's undo of the deletion brings it back, as an undo always does.
    state.undo();
    expect(hasPpTrack(state.committed)).toBe(true);
    links.dispose();
  });

  it('adds the track of a place a version gives anew, once', async () => {
    const { folder, state, links, comes } = await open(lean());
    expect(hasPpTrack(state.committed)).toBe(false);
    expect(folder.applied!.given).not.toContain('styles/pp');
    await comes(spec());
    expect(hasPpTrack(state.committed)).toBe(true);
    expect(folder.applied!.given).toContain('styles/pp');
    deletePpTrack(state);
    await comes(spec((s) => (s.layout.accent = '#445566')));
    await comes(spec((s) => (s.layout.accent = '#778899')));
    expect(hasPpTrack(state.committed)).toBe(false);
    links.dispose();
  });

  it('adds no track while the project holds nothing of the link', async () => {
    const other = new LookFolder();
    const first = other.save(lean());
    const folder = new LookFolder();
    folder.save(lean());
    folder.applied = folder.appliedAs(1);
    const link = lookPort(folder);
    // The project is drawn in the other folder's styles only: another look was put in meanwhile.
    const state = studioState(studioProjectIn(first));
    const links = new StyleLinks(() => 'p1', link.port);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1, { what: 'the link known' });
    await settle();
    expect(holdsLink(state.committed, folder.state)).toBe(false);
    folder.save(spec());
    link.emit(folder.state);
    await settle();
    expect(hasPpTrack(state.committed)).toBe(false);
    links.dispose();
  });
});

describe('a folder opened again after the program was closed', () => {
  /** The first run: its folder, applied, and the project drawn in it; then the second run's folder. */
  async function restart(next: VersionSpec) {
    const before = new LookFolder();
    const v1 = before.save(spec());
    before.applied = before.appliedAs(1);
    const state = studioState(studioProjectIn(v1));
    // The program is closed and started again; the folder was edited meanwhile.
    const folder = new LookFolder();
    folder.save(next);
    folder.applied = before.applied;
    // The record names the drafts of the first run: they are in the family, and still held.
    folder.carried = Object.fromEntries(
      PLACES.map((place) => [place, [before.draft(place, 1)]]),
    ) as Record<string, string[]>;
    for (const [id, pack] of before.packs) folder.packs.set(id, pack);
    const link = lookPort(folder);
    // The folder is opened after the project: the page does not know it yet.
    link.control.known = false;
    const links = new StyleLinks(() => 'p1', link.port);
    links.attach(state);
    links.sync(false);
    await settle();
    return { before, folder, link, links, state };
  }

  it('follows a folder that was edited meanwhile: the picture is the new one, what the person changed stays', async () => {
    const next = spec((s) => {
      s.layout.accent = '#445566';
      s.layout.sizes = { 'styles/combo': 30, 'styles/pp': 30 };
    });
    const { before, folder, links, state } = await restart(next);
    const first = state;
    editClip(first, comboOf(first.committed).id, (clip) => ({
      ...clip,
      options: { ...clip.options, size: 44 },
    }));
    expect(comboOf(first.committed).styleId).toBe(before.draft('styles/combo', 1));
    links.adopt(folder.state);
    await until(() => comboOf(first.committed).styleId === folder.draft('styles/combo', 1), {
      what: 'the new version drawn',
    });
    await settle();
    expect(comboOf(first.committed).theme.accent).toBe('#445566');
    expect(comboOf(first.committed).options.size).toBe(44);
    expect(links.modified(folder.state.link).items).toEqual(['options.size']);
    // The project says the new version is applied now.
    expect(folder.told).toEqual([1]);
    links.dispose();
  });

  it('puts nothing in, and tells nothing, while the drafts of the version applied last cannot be read, and does when they can', async () => {
    const { before, folder, link, links, state } = await restart(
      spec((s) => (s.layout.accent = '#445566')),
    );
    const real = link.port.drafts;
    link.port.drafts = async (except, want) => {
      if (want?.includes(before.draft('styles/combo', 1)) === true) throw new Error('not now');
      return real(except, want);
    };
    links.adopt(folder.state);
    await settle();
    expect(comboOf(state.committed).styleId).toBe(before.draft('styles/combo', 1));
    expect(folder.told).toEqual([]);
    // The state is sent again: tried again, and put in once the drafts can be had.
    link.port.drafts = real;
    link.emit(folder.state);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', 1), {
      what: 'the new version drawn',
    });
    await settle();
    expect(comboOf(state.committed).theme.accent).toBe('#445566');
    expect(folder.told).toEqual([1]);
    links.dispose();
  });

  it('does not bring back a track the person deleted before the program was closed', async () => {
    const { folder, links, state } = await restart(spec((s) => (s.layout.accent = '#445566')));
    deletePpTrack(state);
    links.adopt(folder.state);
    await until(() => comboOf(state.committed).styleId === folder.draft('styles/combo', 1), {
      what: 'the new version drawn',
    });
    await settle();
    expect(comboOf(state.committed).theme.accent).toBe('#445566');
    expect(hasPpTrack(state.committed)).toBe(false);
    links.dispose();
  });

  it('is held by the project while a clip is drawn in a draft of the family', async () => {
    const { before, folder, state } = await restart(spec());
    expect(holdsLink(state.committed, folder.state)).toBe(true);
    // Without what the record names in the family it would hold nothing of the folder.
    const bare = { ...folder.state, families: { ...folder.state.families } };
    for (const place of PLACES) bare.families[place] = [folder.draft(place, 1)];
    expect(before.draft('styles/combo', 1)).not.toBe(folder.draft('styles/combo', 1));
    expect(holdsLink(state.committed, bare)).toBe(false);
  });
});

describe('the track of a place against a model', () => {
  /**
   * The model: the pp track is in the project when the link put it there and the person has not
   * deleted it since; the link puts it there once only (when a version has it and none was ever
   * given), `Apply folder changes` puts it back; an undo takes the person's step back.
   */
  for (const seed of Array.from({ length: 12 }, (_, index) => index + 1)) {
    it(`holds in every history of saves, trips, deletions, undos and restarts (seed ${seed})`, async () => {
      const rng = random(41_000 + seed);
      const pickOf = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
      const randomSpec = (): VersionSpec => {
        const made = rng() < 0.5 ? spec() : lean();
        made.layout.accent = pickOf(['#111111', '#222222', '#333333', '#444444']);
        return made;
      };
      const first = randomSpec();
      let { folder, link, state, links } = await open(first);
      let present = hasPpTrack(state.committed);
      let everGiven = present;
      /** What each person's step of the history was made from: whether the track was there. */
      const stack: boolean[] = [];
      const hasPp = (n: number): boolean => !folder.version(n).spec.layout.omit?.includes('pp');
      const merged = (): void => {
        if (hasPp(folder.shown) && !present && !everGiven) {
          present = true;
          everGiven = true;
          for (let index = 0; index < stack.length; index++) stack[index] = true;
        }
      };
      const quiet = async (): Promise<void> => {
        link.emit(folder.state);
        await until(
          () => comboOf(state.committed).styleId === folder.draft('styles/combo', folder.shown),
          { what: 'the version shown drawn' },
        );
        await settle();
        link.emit(folder.state);
        await settle();
      };
      const log: string[] = [];
      for (let step = 0; step < 25; step++) {
        const roll = rng();
        if (roll < 0.25) {
          folder.save(randomSpec());
          merged();
          log.push(`save ${folder.shown}`);
        } else if (roll < 0.45) {
          folder.show(pickOf(folder.versions).n);
          merged();
          log.push(`show ${folder.shown}`);
        } else if (roll < 0.65) {
          if (present) {
            await quiet();
            stack.push(present);
            deletePpTrack(state);
            present = false;
          }
          log.push('delete');
        } else if (roll < 0.8) {
          await quiet();
          if (stack.length > 0 && state.undo() !== null) present = stack.pop()!;
          log.push('undo');
        } else if (roll < 0.88) {
          await quiet();
          const was = state.undoStep;
          expect(applyFolderChanges(links, state, links.states()[0]!)).toBeNull();
          if (hasPp(folder.shown)) everGiven = true;
          if (state.undoStep !== was) stack.push(present);
          if (hasPp(folder.shown)) present = true;
          log.push('apply');
        } else {
          // The program is closed and started again; the folder was edited meanwhile.
          await quiet();
          const before = folder;
          const next = new LookFolder();
          next.save(randomSpec());
          next.applied = before.applied;
          next.carried = Object.fromEntries(
            PLACES.map((place) => [
              place,
              before.versions.map((version) => before.draft(place, version.n)),
            ]),
          ) as Record<string, string[]>;
          for (const [id, pack] of before.packs) next.packs.set(id, pack);
          links.dispose();
          const port = lookPort(next);
          port.control.known = false;
          const fresh = new StyleLinks(() => 'p1', port.port);
          fresh.attach(state);
          fresh.sync(false);
          await settle();
          fresh.adopt(next.state);
          folder = next;
          link = port;
          links = fresh;
          merged();
          log.push('restart');
        }
        await quiet();
        expect(hasPpTrack(state.committed), `seed ${seed} after ${log.join(', ')}`).toBe(present);
      }
      links.dispose();
    });
  }
});
