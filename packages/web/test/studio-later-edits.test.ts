/**
 * Work that takes a while and then changes the project (files being imported, a file being chosen):
 * what comes of it when another version was opened, the playback was loaded again, the screen was
 * left or the user is in the middle of an edit by the time it is done.
 */
import { builtinSceneChoices } from '@ord/core';
import type { AssetInfo } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, elementClipsOf } from '@ord/core/edit';
import { quietFor } from '../../../test-support/timing.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const ASSET = {
  sha256: PICTURE,
  type: 'png',
  name: 'logo.png',
  bytes: 1,
  durationMs: null,
} as unknown as AssetInfo;

const call = vi.hoisted(() => vi.fn());
const showPlacedNotice = vi.hoisted(() => vi.fn());
const showNotPlacedNotice = vi.hoisted(() => vi.fn());
/** Ends the job that was started last. */
let endImport: (end: unknown) => void = () => {};
vi.mock('../src/ipc.ts', () => ({
  dropMediaFiles: vi.fn(),
  call,
  onEvent: vi.fn(),
  IpcCallError: class extends Error {},
}));
vi.mock('../src/studio/library/place-notice.ts', () => ({ showPlacedNotice, showNotPlacedNotice }));
vi.mock('../src/studio/drop/library-card.ts', () => ({ showLibraryCard: vi.fn() }));
vi.mock('../src/studio/media/media-links.ts', () => ({ copyIntoLibrary: vi.fn() }));
vi.mock('../src/studio/media/import/import-panel.ts', () => ({ openImportPanel: vi.fn() }));
vi.mock('../src/assets/import-jobs.ts', () => ({
  trackImport: (job: unknown, onEnd: (end: unknown) => void) => {
    endImport = (end) => onEnd({ job, asset: null, error: null, speed: null, ...(end as object) });
  },
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetName: () => 'logo.png',
  assetType: () => 'png',
  knownAssets: () => new Map([[PICTURE, ASSET]]),
  mediaLengths: () => new Map(),
  rememberAsset: vi.fn(),
}));
vi.mock('../src/assets/audio-files.ts', () => ({
  audioProblem: async () => null,
  isAudioType: () => false,
}));
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async () => ({ width: 800, height: 600, durationMs: null, soundTracks: 0 }),
}));

const { LaterEdit } = await import('../src/project/later-edit.ts');
const { putInProjectLater } = await import('../src/project/media-list.ts');
const { placingOf } = await import('../src/studio/drop/dropped-files.ts');
const { PendingPlacements } = await import('../src/studio/drop/pending-placements.ts');
const { placeFile } = await import('../src/studio/library/place-file.ts');
const { startImports } = await import('../src/studio/media/import/add-files.ts');
const { libraryFileChooser } = await import('../src/ui/asset-chooser.ts');

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const inspection = {
  token: 't',
  name: 'logo.png',
  kind: 'image',
  durationMs: null,
  shown: { width: 800, height: 600 },
  sounds: [],
  outcome: 'ready',
} as never;
const item = {
  token: 't',
  store: 'copy',
  quality: 'balanced',
  size: 'full',
  sounds: { tracks: [0], mix: false },
} as never;
const arrived = { job: { jobId: 'j' }, asset: ASSET, error: null, speed: null } as never;
const failed = { job: { jobId: 'j' }, asset: null, error: null, speed: null } as never;

/** A picture dropped on the timeline of a project, its import under way. */
function dropped() {
  const state = newState(project());
  const pending = PendingPlacements.of(state);
  const host = {
    state,
    pending,
    prefs: () => ({ linkMode: 'all', askOnDrop: false, pictureSeconds: 5 }),
    params: () => ({
      rules: DEFAULT_TIMELINE_RULES,
      cards: builtinSceneChoices(),
      gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
    }),
    playhead: () => 0,
    toast: vi.fn(),
    openSettings: vi.fn(),
    fit: vi.fn(),
    openLibrary: vi.fn(),
  };
  const where = { kind: 'timeline', at: 10_000, track: null } as const;
  const placing = placingOf(host as never, where, [inspection], [item]);
  placing.started(inspection, 'j');
  return { state, pending, placing };
}

const picturesOf = (state: StudioState) =>
  elementClipsOf(state.committed.timeline).filter((clip) => clip.options.file === PICTURE);
const cardStart = (state: StudioState) =>
  state.committed.timeline.video.flatMap((track) => track.clips).find((c) => c.id === 'results')!
    .start;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('a file dropped on the timeline', () => {
  it('is placed and selected when its import has ended', async () => {
    const { state, placing } = dropped();
    placing.ended('t', arrived);
    await vi.waitFor(() => expect(showPlacedNotice).toHaveBeenCalledTimes(1));
    expect(state.selected.clips).toEqual(picturesOf(state).map((clip) => clip.id));
    expect(state.selected.clips).toHaveLength(1);
  });

  it('goes in neither version, and is told of, when another version was opened meanwhile', async () => {
    const { state, placing } = dropped();
    const [first, other] = [state.committed, project()];
    state.reset(other);
    placing.ended('t', arrived);
    await vi.waitFor(() => expect(showNotPlacedNotice).toHaveBeenCalledWith(['logo.png']));
    expect(state.committed).toBe(other);
    expect(picturesOf(state)).toEqual([]);
    expect(first.media).toEqual([]);
    expect(showPlacedNotice).not.toHaveBeenCalled();
  });

  it('tells nothing of another version for an import that failed', async () => {
    const { state, placing } = dropped();
    state.reset(project());
    placing.ended('t', failed);
    await quietFor(50);
    expect(showNotPlacedNotice).not.toHaveBeenCalled();
  });

  it('waits for the drag in progress, keeps it and leaves its selection', async () => {
    const { state, placing } = dropped();
    const before = cardStart(state);
    state.selectClip('results');
    state.previewEdit({ op: 'move', clips: ['results'], delta: 1000, alone: false });
    placing.ended('t', arrived);
    await quietFor(250);
    expect(state.dragging).toBe(true);
    expect(picturesOf(state)).toEqual([]);
    state.finish('Move clips');
    await vi.waitFor(() => expect(picturesOf(state)).toHaveLength(1));
    expect(cardStart(state) - before).toBe(1000);
    expect(state.selected.clips).toEqual(['results']);
  });
});

describe('the places held for files being imported', () => {
  it('stay for a studio that is made again on the project', () => {
    const { state, pending } = dropped();
    expect(PendingPlacements.of(state)).toBe(pending);
    // The project read again from its file is the same version.
    state.reset(project(), true);
    expect(PendingPlacements.of(state).all.map((held) => held.jobId)).toEqual(['j']);
  });

  it('are not shown in another version, and end with their import all the same', () => {
    const { state, pending, placing } = dropped();
    state.reset(project());
    expect(pending.all).toEqual([]);
    placing.started(inspection, 'late');
    expect(pending.all).toEqual([]);
    placing.ended('t', failed);
    expect(pending.all).toEqual([]);
  });
});

describe('the place held for a file that arrived', () => {
  const heldNow = (pending: { all: readonly { jobId: string }[] }) =>
    pending.all.map((held) => held.jobId);

  it('stays while the user’s drag is waited for, until the clip is there', async () => {
    const { state, pending, placing } = dropped();
    state.previewEdit({ op: 'move', clips: ['results'], delta: 1000, alone: false });
    placing.ended('t', arrived);
    await quietFor(250);
    expect(heldNow(pending)).toEqual(['j']);
    const clipsWhenGone: number[] = [];
    pending.subscribe(() => clipsWhenGone.push(picturesOf(state).length));
    state.finish('Move clips');
    await vi.waitFor(() => expect(heldNow(pending)).toEqual([]));
    expect(clipsWhenGone).toEqual([1]);
  });

  it('is given back at once for a file that did not arrive', () => {
    const { pending, placing } = dropped();
    placing.ended('t', failed);
    expect(heldNow(pending)).toEqual([]);
  });
});

describe('a file of the library put on the timeline', () => {
  it('is named when another version was opened while it was read', async () => {
    const state = newState(project());
    const placing = placeFile(state, PICTURE, {
      playhead: 0,
      drop: null,
      params: {} as never,
      pictureMs: 5000,
    });
    state.reset(project());
    expect(await placing).toEqual({
      ok: false,
      problem: 'logo.png was not placed: another version was opened.',
    });
  });
});

describe('a file added in the Media tab', () => {
  const add = async (state: StudioState) => {
    const toast = vi.fn();
    const work = new LaterEdit(state);
    call.mockResolvedValue({ jobs: [{ jobId: 'j', token: 't' }] });
    const host = {
      prefs: vi.fn(),
      toast,
      openSettings: vi.fn(),
      addToProject: (asset: AssetInfo) => putInProjectLater(work, asset, toast),
    };
    await startImports(host as never, [inspection], [item]);
    return toast;
  };

  it('goes in the project’s list once the drag in progress has ended', async () => {
    const state = newState(project());
    const toast = await add(state);
    state.previewEdit({ op: 'move', clips: ['results'], delta: 1000, alone: false });
    endImport({ asset: ASSET });
    await quietFor(250);
    expect(state.dragging).toBe(true);
    state.finish('Move clips');
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith('logo.png was added to the library.', 'success'),
    );
    expect(state.committed.media.map((asset) => asset.sha256)).toEqual([PICTURE]);
  });

  it('stays in the library only when another version was opened, and says so', async () => {
    const state = newState(project());
    const toast = await add(state);
    state.reset(project());
    endImport({ asset: ASSET });
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls).toEqual([
      [
        'logo.png was added to the library. It was not put in the project: another version was opened.',
        'success',
      ],
    ]);
    expect(state.committed.media).toEqual([]);
  });
});

describe('a file chosen for the project', () => {
  const picking = (state: StudioState, meanwhile: () => void) => {
    const toast = vi.fn();
    call.mockImplementation(async () => {
      meanwhile();
      return ASSET;
    });
    return { toast, picked: libraryFileChooser(toast, state).pick(['png']) };
  };

  it('is given once the edit in progress has ended', async () => {
    const state = newState(project());
    const { picked } = picking(state, () => state.preview({}));
    const given = vi.fn();
    void picked.then(given);
    await quietFor(250);
    expect(given).not.toHaveBeenCalled();
    state.cancel();
    expect(await picked).toBe(PICTURE);
  });

  it('is not given for another version, and that is told', async () => {
    const state = newState(project());
    const { picked, toast } = picking(state, () => state.reset(project()));
    expect(await picked).toBeNull();
    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(/logo\.png was added to the library.*another version/),
      'warning',
    );
  });
});

describe('an edit made later', () => {
  it('gives up when the edit in progress lasts longer than it may wait', async () => {
    const state = newState(project());
    state.preview({});
    expect(await new LaterEdit(state).ready(150)).toBe('busy');
  });

  it('is of no use once the screen was left, also in the middle of a wait', async () => {
    const state = newState(project());
    state.preview({});
    const waiting = new LaterEdit(state).ready();
    state.close();
    expect(await waiting).toBe('closed');
  });

  it('leaves the selection to a user who is typing, not to one who ticked a box', () => {
    // Matches the first of the selectors asked for, an input that is none of the kinds it leaves out.
    const input = (type: string) => ({
      matches: (selector: string) =>
        !selector.slice(0, selector.indexOf(')') + 1).includes(`[type="${type}"]`),
    });
    for (const [type, undisturbed] of [
      ['text', false],
      ['number', false],
      ['checkbox', true],
      ['range', true],
    ] as const) {
      vi.stubGlobal('document', { activeElement: input(type) });
      expect(new LaterEdit(newState(project())).undisturbed, type).toBe(undisturbed);
    }
  });

  it('counts its own steps as no act of the user', () => {
    const state = newState(project());
    const [work, other] = [new LaterEdit(state), new LaterEdit(state)];
    work.own(() => void state.commit({ layoutPresetId: 'x' }, 'Layout preset'));
    expect(work.undisturbed).toBe(true);
    expect(other.undisturbed).toBe(false);
  });
});
