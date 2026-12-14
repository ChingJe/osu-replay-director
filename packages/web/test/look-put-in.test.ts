// Putting a whole look in a project: one step that undo takes back, refused on a locked track,
// nothing done for a project that was left while the drafts loaded.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { until } from '../../../test-support/timing.ts';
import { lockedChange, putLookIn } from '../src/layout-presets/look-put-in.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { settle } from './style-folder-fixtures.ts';
import {
  LookFolder,
  comboOf,
  lookPort,
  ppOf,
  studioProjectIn,
  studioState,
} from './look-links-fixtures.ts';

const spec = (accent: string, size: number): VersionSpec => ({
  places: Object.fromEntries(
    PLACES.map((place) => [place, { sizeDefault: 10, sizeMax: 100, hasGlow: true, box: 200 }]),
  ) as VersionSpec['places'],
  layout: { accent, sizes: { 'styles/combo': size }, boxes: {}, accents: {} },
});

/** A project drawn in one folder, and another folder that is new to it. */
async function open(project = { id: 'p1' }) {
  const mine = new LookFolder();
  const first = mine.save(spec('#111111', 12));
  const other = new LookFolder();
  other.save(spec('#aa5500', 33));
  const state = studioState(studioProjectIn(first));
  const port = lookPort(other);
  const links = new StyleLinks(() => project.id, port.port);
  links.attach(state);
  links.sync(false);
  await settle();
  const folder = other.state;
  links.adopt(folder);
  const put = (label = 'New style folder') =>
    putLookIn({
      links,
      state,
      folder,
      label,
      mark: links.here(),
      prefs: DEFAULT_PREFS as never,
    });
  return { other, state, links, folder, put, project };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('putting a look in', () => {
  it('is one step that an undo takes back, and tells the main process the version', async () => {
    const { other, state, put } = await open();
    const before = state.committed;
    expect(await put()).toBe('done');
    expect(comboOf(state.committed).styleId).toBe(other.draft('styles/combo', 1));
    expect(ppOf(state.committed).styleId).toBe(other.draft('styles/pp', 1));
    expect(comboOf(state.committed).options.size).toBe(33);
    expect(comboOf(state.committed).theme.accent).toBe('#aa5500');
    expect(state.undoLabel).toBe('New style folder');
    expect(other.told).toEqual([1]);
    state.undo();
    expect(state.committed.timeline).toEqual(before.timeline);
    expect(state.undoLabel).not.toBe('New style folder');
  });

  it('refuses a locked track without a step, and says which', async () => {
    const { state, put } = await open();
    const before = state.committed;
    state.commit(
      {
        timeline: {
          ...before.timeline,
          video: before.timeline.video.map((track) =>
            track.clips.some((clip) => clip.id === comboOf(before).id)
              ? { ...track, locked: true }
              : track,
          ),
        },
      },
      'Lock',
    );
    const steps = state.undoLabel;
    await expect(put()).rejects.toThrow(/locked/);
    expect(state.undoLabel).toBe(steps);
    expect(comboOf(state.committed).styleId).toBe(comboOf(before).styleId);
  });

  it('changes nothing in a project that was left while the drafts loaded', async () => {
    const { other, state, links, put, project } = await open();
    const before = state.committed;
    const answer = put();
    project.id = 'p2';
    links.sync(false);
    expect(await answer).toBe('left');
    await until(() => other.told.length === 0, { what: 'nothing told' });
    expect(state.committed).toBe(before);
  });
  it('counts a locked track that goes, or whose clips change, as a change of it', () => {
    const { timeline } = studioProjectIn(new LookFolder().save(spec('#111111', 12)));
    const [first, ...rest] = timeline.video;
    const locked = { ...first!, locked: true };
    const before = { ...timeline, video: [locked, ...rest] };
    expect(lockedChange(before, before)).toBeNull();
    expect(lockedChange(before, { ...timeline, video: rest })).toMatch(/locked/);
    expect(
      lockedChange(before, { ...timeline, video: [{ ...locked, name: 'other' }, ...rest] }),
    ).toMatch(/locked/);
    // A track that is not locked may go.
    expect(lockedChange(timeline, { ...timeline, video: rest })).toBeNull();
  });
});
