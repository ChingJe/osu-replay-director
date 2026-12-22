// Putting a whole look in a project: one step that undo takes back, refused on a locked track,
// nothing done for a project that was left while the drafts loaded.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLACES } from '../../../test-support/look-follow-fixtures.ts';
import type { VersionSpec } from '../../../test-support/look-follow-fixtures.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import type { EditTimeline, ElementClip, VideoClip } from '@ord/core/edit';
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
  const put = (label = 'New style folder', more: Partial<Parameters<typeof putLookIn>[0]> = {}) =>
    putLookIn({
      links,
      state,
      folder,
      label,
      mark: links.here(),
      prefs: DEFAULT_PREFS as never,
      ...more,
    });
  return { other, mine, port, state, links, folder, put, project };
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

describe('what a step that puts a look in leaves alone, or does not wait for', () => {
  it('stays, and with its link, when the main process cannot be told the version; it is told later', async () => {
    const { other, port, state, links, put } = await open();
    port.control.failApplied = true;
    expect(await put()).toBe('done');
    expect(state.undoLabel).toBe('New style folder');
    expect(links.states()).toHaveLength(1);
    expect(other.stopped).toEqual([]);
    expect(other.told).toEqual([]);
    // The state comes again: what was not told is told then.
    port.control.failApplied = false;
    port.emit(other.state);
    await until(() => other.told.length === 1, { what: 'the version told' });
    expect(other.told).toEqual([1]);
    expect(other.toldGiven[0]).toEqual(expect.arrayContaining(['styles/combo', 'styles/pp']));
    links.dispose();
  });

  it('makes no step and stops the link when the dialog was closed before it', async () => {
    const { other, state, put } = await open();
    const before = state.committed;
    expect(await put('New style folder', { cancelled: () => true })).toBe('left');
    expect(state.committed).toBe(before);
    expect(other.stopped).toHaveLength(1);
    expect(other.told).toEqual([]);
  });

  it('makes no step when the dialog was closed while the drafts loaded', async () => {
    const { other, port, state, put } = await open();
    const before = state.committed;
    let release!: () => void;
    port.control.holdDrafts = new Promise<void>((resolve) => (release = resolve));
    let closed = false;
    const answer = put('New style folder', { cancelled: () => closed });
    closed = true;
    release();
    expect(await answer).toBe('left');
    expect(state.committed).toBe(before);
    expect(other.stopped).toHaveLength(1);
  });

  it('waits for a drag that was begun while the drafts loaded', async () => {
    const { other, state, put } = await open();
    const answer = put();
    state.preview({ layoutPresetId: 'dragged' });
    await quietFor(250);
    expect(state.dragging).toBe(true);
    expect(other.told).toEqual([]);
    state.finish('Drag');
    expect(await answer).toBe('done');
    expect(state.undoLabel).toBe('New style folder');
    state.undo();
    expect(comboOf(state.committed).styleId).not.toBe(other.draft('styles/combo', 1));
  });

  it('takes nothing away when the folder was made from the project as it is', async () => {
    const { other, mine, state, put } = await open();
    // A second combo clip on a track of its own, in a style the folder has no place for.
    const { timeline } = state.committed;
    const first = timeline.video
      .flatMap((track) => track.clips)
      .find((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'combo')!;
    const second: ElementClip = {
      ...structuredClone(first),
      id: 'second',
      styleId: 'builtin:combo.arc',
    };
    state.commit(
      {
        timeline: {
          ...timeline,
          video: [
            ...timeline.video,
            {
              id: 'second-combo',
              name: 'Second combo',
              group: null,
              locked: false,
              kind: 'video',
              disabled: false,
              clips: [second as VideoClip],
              transitions: [],
            },
          ],
        } as EditTimeline,
      },
      'Add',
    );
    const before = state.committed;
    const keep = new Map<string, string>(
      ['styles/combo', 'styles/pp', 'cards/results', 'thumbnail'].map((place) => [
        place,
        mine.draft(place as 'styles/combo', 1),
      ]),
    );
    expect(await put('New style folder', { keep })).toBe('done');
    const after = state.committed;
    // The same tracks and clips; only the styles of the folder's places are the folder's.
    const back = new Map<string, string>(
      ['styles/combo', 'styles/pp', 'cards/results', 'thumbnail'].map((place) => [
        other.draft(place as 'styles/combo', 1),
        mine.draft(place as 'styles/combo', 1),
      ]),
    );
    const named = (project: typeof before) =>
      // What a clip keeps for another style (`zKept…`) is never drawn: it is left out.
      JSON.parse(JSON.stringify(project.timeline), (key, value: unknown) => {
        if (/^zKept/.test(key)) return undefined;
        return key === 'styleId' && typeof value === 'string' ? (back.get(value) ?? value) : value;
      }) as unknown;
    expect(named(after)).toEqual(named(before));
    expect(after.timeline.video.map((track) => track.id)).toEqual(
      before.timeline.video.map((track) => track.id),
    );
    const clips = after.timeline.video.flatMap((track) => track.clips) as ElementClip[];
    expect(clips.find((clip) => clip.id === 'second')!.styleId).toBe('builtin:combo.arc');
    expect(clips.find((clip) => clip.id === comboId(before))!.styleId).toBe(
      other.draft('styles/combo', 1),
    );
    // The folder's own values are not put in: the person's 12 stays, not the folder's 33.
    expect(comboOf(after).options.size).toBe(12);
    expect(comboOf(after).theme.accent).toBe('#111111');
    expect(state.undoLabel).toBe('New style folder');
    expect(other.toldGiven[0]).toEqual(expect.arrayContaining(['styles/combo', 'styles/pp']));
  });
});

const comboId = (project: ReturnType<typeof studioProjectIn>): string => comboOf(project).id;
